"""Simplifies the two trial years, gives neighbours different colours and places the names."""
import json, struct, sys
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import shape, mapping

IN, NE, OUT = map(Path, sys.argv[1:4])


def rounded(g, tol):
    s = shapely.set_precision(shapely.make_valid(g.simplify(tol)), .01)
    return shapely.unary_union([p for p in getattr(s, "geoms", [s]) if p.geom_type in ("Polygon", "MultiPolygon")])


def colours(geoms, groups, k, reach):
    """Most crowded first; each group takes the colour least used around it, never a neighbour's."""
    names = sorted(set(groups))
    ix = {n: i for i, n in enumerate(names)}
    near = [dict() for _ in names]
    tree = shapely.STRtree(geoms)
    a, b = tree.query(geoms, predicate="dwithin", distance=reach)
    for i, j in zip(a, b):
        p, q = ix[groups[i]], ix[groups[j]]
        if p != q:
            near[p][q] = 1
    # a second ring counts a little, so the same colour does not sit two doors away if it can be helped
    got, count = {}, np.zeros(k)
    while len(got) < len(names):
        i = max((n for n in range(len(names)) if n not in got), key=lambda n: (len({got[m] for m in near[n] if m in got}), len(near[n])))
        taken = {got[m] for m in near[i] if m in got}
        second = [got[m] for q in near[i] for m in near[q] if m in got and m != i]
        free = [c for c in range(k) if c not in taken] or list(range(k))
        c = min(free, key=lambda c: (second.count(c), count[c]))
        got[i] = c
        count[c] += 1
    clash = sum(got[i] == got[j] for i in range(len(names)) for j in near[i]) // 2
    return [got[ix[g]] for g in groups], clash, max(len(n) for n in near)


def fc(rows):
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "id": i, "properties": p, "geometry": mapping(g)} for i, (g, p) in enumerate(rows)]}


def biggest(g):
    return max(getattr(g, "geoms", [g]), key=lambda p: p.area * np.cos(np.radians(p.centroid.y)))


def km2(g):
    return g.area * 12365 * float(np.cos(np.radians(g.centroid.y)))


def build(rows, name, group, k, tol, reach):
    geoms = [rounded(shape(f["geometry"]), tol) for f in rows]
    keep = [i for i, g in enumerate(geoms) if not g.is_empty]
    rows, geoms = [rows[i] for i in keep], [geoms[i] for i in keep]
    groups = [f["properties"].get(group) or f["properties"][name] for f in rows]
    col, clash, most = colours(geoms, groups, k, reach)
    print(f"  {len(rows)} shapes, most neighbours {most}, neighbours sharing a colour: {clash}")
    shapes = [(g, {"n": f["properties"][name], "g": gr, "c": c}) for g, f, gr, c in zip(geoms, rows, groups, col)]
    best = {}
    for g, f, c in zip(geoms, rows, col):
        n, a = f["properties"][name], km2(g)
        if n not in best or a > best[n][1]:
            best[n] = (g, a, c)
    names = []
    for n, (g, a, c) in best.items():
        p = shapely.maximum_inscribed_circle(biggest(g), tolerance=.2).coords[0]
        names.append((shapely.Point(round(p[0], 2), round(p[1], 2)), {"n": n, "a": round(a), "c": c}))
    names.sort(key=lambda r: -r[1]["a"])
    return fc(shapes), fc(names)


for y in (1492, 1969):
    print(y)
    d = json.loads((IN / f"{y}.json").read_text())
    s, sn = build(d["states"], "NAME", "SUBJECTO", 9, .06, .12)
    out = {"states": s, "stateNames": sn}
    if d["peoples"]:
        out["peoples"], out["peopleNames"] = build(d["peoples"], "N", "N", 5, .08, .05)
    f = OUT / f"{y}.json"
    f.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print("  ", f.stat().st_size // 1024, "KB")


def shp(path):
    """The geometry of a shapefile, and its table."""
    b = path.with_suffix(".shp").read_bytes()
    i, out = 100, []
    while i < len(b):
        n = struct.unpack(">i", b[i + 4:i + 8])[0] * 2
        r = b[i + 8:i + 8 + n]; i += 8 + n
        if struct.unpack("<i", r[:4])[0] == 0:
            out.append([]); continue
        np_, nt = struct.unpack("<ii", r[36:44])
        parts = list(struct.unpack(f"<{np_}i", r[44:44 + 4 * np_])) + [nt]
        pts = np.frombuffer(r, "<f8", nt * 2, 44 + 4 * np_).reshape(-1, 2)
        out.append([pts[parts[k]:parts[k + 1]] for k in range(np_)])
    b = path.with_suffix(".dbf").read_bytes()
    cnt, head, size = struct.unpack("<IHH", b[4:12])
    cols, o = [], 32
    while b[o] != 13:
        cols.append((b[o:o + 11].split(b"\0")[0].decode(), b[o + 16])); o += 32
    table = []
    for r in range(cnt):
        p, row = head + r * size + 1, {}
        for c, w in cols:
            row[c.lower()] = b[p:p + w].decode("utf8", "replace").strip("\0 "); p += w
        table.append(row)
    return list(zip(out, table))


rivers = []
for parts, t in shp(NE / "riv/ne_50m_rivers_lake_centerlines"):
    g = shapely.MultiLineString([p for p in parts if len(p) > 1]).simplify(.04)
    rivers.append((shapely.set_precision(g, .01), {"r": int(float(t.get("scalerank") or 9))}))
lakes = []
for parts, t in shp(NE / "lakes/ne_50m_lakes"):
    if "eservoir" in t.get("featurecla", ""):
        continue     # a dam was not there yet
    polys = shapely.polygonize([shapely.LinearRing(p) for p in parts]).geoms
    lakes += [(rounded(p, .02), {}) for p in polys if p.area > .15]
(OUT / "water.json").write_text(json.dumps({"rivers": fc(rivers), "lakes": fc([l for l in lakes if not l[0].is_empty])}, separators=(",", ":")))
print("rivers", len(rivers), "lakes", len(lakes), (OUT / "water.json").stat().st_size // 1024, "KB")

# the land itself, for the looks where the sea is painted and has no land of its own
land = []
for parts, t in shp(NE / "land/ne_50m_land"):
    out_, holes = [], []
    for p in parts:
        ring = shapely.Polygon(p)
        (holes if shapely.is_ccw(ring.exterior) else out_).append(ring)
    g = rounded(shapely.make_valid(shapely.difference(shapely.unary_union(out_), shapely.unary_union(holes))), .05)
    land += [(p, {}) for p in getattr(g, "geoms", [g]) if not p.is_empty and p.area > .02]
(OUT / "land.json").write_text(json.dumps(fc(land), separators=(",", ":")))
print("land", len(land), (OUT / "land.json").stat().st_size // 1024, "KB")
