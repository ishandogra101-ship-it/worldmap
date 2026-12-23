"""Read the three border sources into one list of dated shapes.

Every shape: source, id, name, article, Wikidata id, the first and last year it
is on the map, its outline, and which of its lines are documented.

A year on the map is the world as it stood on 31 December of that year.
"""
import glob, json, pickle
from multiprocessing import Pool
import numpy as np
import shapely
from shapely.geometry import shape
from common import SRC, WORK, clio_leaves, from_hist, iso

GRID = 0.001      # degrees, about 100 m. Every coordinate in the pipeline sits on this grid.
THIN = 0.004      # OpenHistoricalMap is traced street by street in places; 400 m is plenty here
NEAR = 0.02       # a line this close to a CShapes border is that border


def snap(g):
    return shapely.make_valid(shapely.set_precision(g, GRID))


def polygons(g):
    if g is not None and g.geom_type in ("Polygon", "MultiPolygon"):
        return None if g.is_empty else g
    ps = [p for p in shapely.get_parts(g) if p.geom_type == "Polygon" and not p.is_empty] if g is not None else []
    return shapely.union_all(np.array(ps, dtype=object), grid_size=GRID) if ps else None


# ---------------------------------------------------------------- CShapes 2.0
def cshapes():
    t = json.loads((SRC / "cshapes/gw.topojson").read_text())
    arcs = [np.array(a)[:, :2] for a in t["arcs"]]

    def ring(r):
        out = []
        for i in r:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.append(a if not out else a[1:])
        return np.concatenate(out)

    out = []
    for o in next(iter(t["objects"].values()))["geometries"]:
        if not o.get("arcs"):
            continue
        p = o["properties"]
        ps = [o["arcs"]] if o["type"] == "Polygon" else o["arcs"]
        g = polygons(snap(shapely.multipolygons([shapely.Polygon(ring(q[0]), [ring(h) for h in q[1:]]) for q in ps])))
        a, b = iso(p["start"]), iso(p["end"])
        out.append(dict(src="cshapes", id=f"c{p['fid']}", name=p["country_name"], code=p["gwcode"], owner=p["owner"], status=p["status"],
                        cap=(p["capname"], p["caplong"], p["caplat"]), f=a[0], t=b[0] if b[1:] == (12, 31) else b[0] - 1,
                        geom=g, defined=str(p["b_def"]) == "1"))
    return [s for s in out if s["f"] <= s["t"] and s["geom"] is not None]


# ---------------------------------------------------------- OpenHistoricalMap
def _read(f):
    ways, rels = {}, []
    for e in json.loads(open(f).read())["elements"]:
        if e["type"] == "way" and "geometry" in e:
            ok = [i for i, p in enumerate(e["geometry"]) if p]
            ways[e["id"]] = (np.array([e["nodes"][i] for i in ok], dtype=np.int64),
                             np.array([(e["geometry"][i]["lon"], e["geometry"][i]["lat"]) for i in ok]),
                             any(k.startswith("source") for k in e.get("tags", {})))
        elif e["type"] == "relation":
            rels.append((e["id"], e["tags"], [(m["ref"], m.get("role", "")) for m in e.get("members", []) if m["type"] == "way"]))
    return ways, rels


def _thin(xy):
    if len(xy) < 3:
        return xy
    line = shapely.linestrings(xy)
    out = shapely.get_coordinates(shapely.simplify(line, THIN))
    closed = np.array_equal(xy[0], xy[-1])
    return out if not closed or len(out) > 4 else shapely.get_coordinates(shapely.simplify(line, THIN / 20))


_W = {}


def _assemble(rel):
    rid, tags, members = rel
    why = None
    lines = {"outer": [], "inner": []}
    for ref, role in members:
        if ref not in _W:
            why = "a border line is missing"
        elif role in ("outer", "inner", ""):
            lines["inner" if role == "inner" else "outer"] += _W[ref][0]

    def area(ls):
        n = shapely.union_all(np.array(ls, dtype=object), grid_size=GRID)
        faces, cut, dangle, _ = shapely.polygonize_full([n])
        loose = (cut.length + dangle.length) / max(n.length, 1e-9)
        ps = list(faces.geoms)
        return (shapely.union_all(np.array(ps, dtype=object), grid_size=GRID) if ps else None), loose

    if not lines["outer"]:
        return dict(rid=rid, tags=tags, geom=None, why="no outline")
    g, loose = area(lines["outer"])
    if loose > 0.002:
        why = "the outline does not close"
    if g is not None and lines["inner"]:
        h, _ = area(lines["inner"])
        if h is not None:
            g = shapely.difference(g, h, grid_size=GRID)
    g = polygons(g)
    said = any(k.startswith("source") for k in tags)
    doc = [l for ref, role in members if ref in _W and (said or _W[ref][1]) for l in _W[ref][0]]
    return dict(rid=rid, tags=tags, geom=g, why=why or (None if g is not None else "no area"), doc=shapely.multilinestrings([doc])[0] if doc else None)


def ohm(surveyed):
    """`surveyed`: the well-defined CShapes borders. A line that is still one of those counts as documented."""
    files = sorted(glob.glob(str(SRC / "ohm/geom_*.json")))
    ways, rels = {}, []
    with Pool(4) as pool:
        for w, r in pool.imap(_read, files, chunksize=1):
            ways.update(w)
            rels += r
    ids, n = np.unique(np.concatenate([w[0] if len(w[0]) and w[0][0] != w[0][-1] else w[0][:-1] for w in ways.values()]), return_counts=True)
    shared = ids[n > 1]   # sorted, so membership is a binary search

    def is_shared(nodes):
        i = np.minimum(np.searchsorted(shared, nodes), len(shared) - 1)
        return shared[i] == nodes

    band = shapely.STRtree(shapely.get_parts(shapely.segmentize(surveyed, 0.5)))
    for wid, (nodes, xy, said) in ways.items():
        if len(xy) < 2:
            _W[wid] = ([], said)
            continue
        stop = is_shared(nodes)
        stop[0] = stop[-1] = True
        at = np.flatnonzero(stop)
        segs = [np.round(_thin(xy[a:b + 1]) / GRID) * GRID for a, b in zip(at[:-1], at[1:])]
        segs = [s[np.r_[True, np.any(np.diff(s, axis=0) != 0, axis=1)]] for s in segs]
        ls = [shapely.linestrings(s) for s in segs if len(s) > 1]
        if ls and not said:
            pts = shapely.points(shapely.get_coordinates(shapely.segmentize(shapely.multilinestrings([ls])[0], 0.1)))
            _, d = band.query_nearest(pts, max_distance=NEAR, return_distance=True, all_matches=False)
            said = len(d) >= 0.9 * len(pts)
        _W[wid] = (ls, said)
    del ways
    with Pool(4) as pool:
        made = pool.map(_assemble, rels, chunksize=20)
    good, bad = [], []
    for m in made:
        t = m["tags"]
        a, b = iso(t.get("start_date")), iso(t.get("end_date"))
        if m["why"] or a is None or (t.get("end_date") and b is None):
            bad.append((m["rid"], t.get("name:en") or t.get("name"), m["why"] or "its dates cannot be read"))
            continue
        last = 9999 if b is None else b[0] if b[1:] == (12, 31) else b[0] - 1
        if last < a[0]:
            continue   # came and went inside one year
        good.append(dict(src="ohm", id=f"o{m['rid']}", name=t.get("name:en") or t.get("name"), qid=(t.get("wikidata") or "").split(";")[0] or None, tags=t,
                         f=a[0], t=last, geom=m["geom"], doc=m["doc"]))
    return good, bad


# ---------------------------------------------------------------- Cliopatria
def _clio(f):
    p = f["properties"]
    g = polygons(snap(shape(f["geometry"])))
    whole = p["MemberOf"].split(";")[0].strip("()") if p["MemberOf"] else None
    return dict(src="clio", name=p["Name"], wp=p["Wikipedia"], qid=(p["Wikidata"] or "").split(";")[0] or None, whole=whole, f=from_hist(p["FromYear"]), t=from_hist(p["ToYear"]), geom=g)


def clio():
    with Pool(4) as pool:
        out = pool.map(_clio, clio_leaves(), chunksize=200)
    out = [s for s in out if s["geom"] is not None]
    for i, s in enumerate(out):
        s["id"] = f"k{i}"
    return out


def main():
    c = cshapes()
    surveyed = shapely.union_all(np.array([shapely.boundary(s["geom"]) for s in c if s["defined"]], dtype=object), grid_size=GRID)
    k = clio()
    print(len(c), "CShapes,", len(k), "Cliopatria", flush=True)
    o, bad = ohm(surveyed)
    print(len(o), "OpenHistoricalMap,", len(bad), "refused", flush=True)
    pickle.dump(dict(cshapes=c, ohm=o, clio=k, refused=bad, surveyed=surveyed), open(WORK / "sources.pkl", "wb"))


if __name__ == "__main__":
    main()
