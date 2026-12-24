"""Join the squares back into states and write what the app loads.

Two versions of every era. The light one is for the whole world on one screen.
The detailed one is fetched only when somebody zooms in.
"""
import bisect, collections, gzip, json, os, pickle, shutil, subprocess
from multiprocessing import Pool
from pathlib import Path
import numpy as np
import shapely
import compose, names
from common import LAST, ROOT, WORK, from_hist, show
from compose import FIRST, G, name_of
from sources import GRID

OUT = ROOT / "public/data/borders"
CUTS = [-3000, -500, 1, 400, 800, 1100, 1300, 1500, 1650, 1780, 1850, 1886, 1920, 1950, LAST + 1]
HEAVY = 300_000 # bytes as sent; a longer download than this on a phone means the period is cut in two
OWNERS = json.loads((ROOT / "facts/owner-names.json").read_text())["owners"]
LIGHT = 4000    # metres; under a pixel until the map is well zoomed in


def runs(items):
    """[(a, b, thing)] -> consecutive stretches of years with the same set of things."""
    edges = sorted({a for a, _, _ in items} | {b + 1 for _, b, _ in items})
    starts, ends = collections.defaultdict(list), collections.defaultdict(list)
    for i, (a, b, _) in enumerate(items):
        starts[a].append(i)
        ends[b + 1].append(i)
    live, out = set(), []
    for a, z in zip(edges, edges[1:]):
        live -= set(ends[a])
        live |= set(starts[a])
        if live:
            out.append((a, z - 1, tuple(sorted(live))))
    return out


def join(job):
    key, items = job
    geoms = [shapely.from_wkb(x[2][0]) for x in items]
    done, out = {}, []
    for a, b, ids in runs(items):
        if ids not in done:
            g = shapely.union_all(np.array([geoms[i] for i in ids], dtype=object), grid_size=GRID) if len(ids) > 1 else geoms[ids[0]]
            ps = [p for p in shapely.get_parts(g) if p.geom_type == "Polygon"]
            done[ids] = shapely.to_geojson(shapely.multipolygons([ps])[0] if len(ps) > 1 else ps[0]) if ps else None
        srcs = sorted({s for i in ids for s in items[i][2][2].split("+")})
        out.append((a, b, done[ids], sum(items[i][2][1] for i in ids), srcs))
    return key, [o for o in out if o[2]]


def owner_names(name, realm, a, b):
    """[(a, b, owner)]: a colony's record can outlast the government that owned it, and then the name changes with the year."""
    for o in OWNERS.values():
        if realm in o["names"] and name != realm:
            cuts = [(from_hist(y), n) for y, n in o["from"]]
            out = [(a, min(b, cuts[0][0] - 1), realm)]
            out += [(max(a, y), min(b, z - 1), n) for (y, n), (z, _) in zip(cuts, cuts[1:] + [(b + 1, None)])]
            return [x for x in out if x[0] <= x[1]]
    return [(a, b, realm)]


def extents(held):
    """How much land each state held, and each empire with everything under it: data/extent.json."""
    extent = {}
    for kind, lists in held.items():
        extent[kind] = {}
        for n, xs in lists.items():
            if kind == "wholes" and len(held["parts"].get(n, [])) == len(xs):
                continue
            out = []
            for a, b, ids in runs(xs):
                k = round(sum(xs[i][2] for i in ids))
                if out and out[-1][3] == a - 1 and abs(out[-1][2] - k) < k * 0.002:
                    out[-1][1], out[-1][3] = show(b), b
                elif k:
                    out.append([show(a), show(b), k, b])
            extent[kind][n] = [o[:3] for o in out]
    (ROOT / "public/data/extent.json").write_text(json.dumps(extent, ensure_ascii=False, separators=(",", ":")))


def main():
    chosen = pickle.load(open(WORK / "chosen.pkl", "rb"))
    G["wd"] = json.loads((WORK / "wikidata.json").read_text())
    faces, lines = collections.defaultdict(list), collections.defaultdict(list)
    for f in sorted(Path(os.environ.get("TILES", WORK / "tiles")).glob("*.pkl")):
        for kind, area, a, b, key in pickle.loads(f.read_bytes()):
            if kind == "face":
                n, src, wkb = key
                faces[n].append((a, b, (wkb, area, src)))
            else:
                lines[key].append((a, b))
    print(len(faces), "states,", len(lines), "stretches of border", flush=True)

    # which records of the sources each state came from, so the app can link to them
    records = collections.defaultdict(list)
    for s in chosen["ohm"] + chosen["cshapes"]:
        records[name_of(s)[0]].append((s["f"], s["t"], s["src"], s["id"][1:].split(".")[0]))

    with Pool(4) as pool:
        joined = pool.map(join, sorted(faces.items(), key=lambda kv: -len(kv[1])), chunksize=1)

    feats, held = [], dict(parts=collections.defaultdict(list), wholes=collections.defaultdict(list))
    for (name, realm, wp), rows in joined:
        for a, b, gj, area, srcs, realm in [(x, y, *r[2:], o) for r in rows for x, y, o in owner_names(name, realm, r[0], r[1])]:
            p = dict(NAME=name, SUBJECTO=realm, FROM=show(a), TO=show(b), S="".join({"cshapes": "s", "ohm": "o", "clio": "c"}[s] for s in srcs))
            if wp:
                p["WP"] = wp
            r = sorted({i for f, t, src, i in records[name] if src == "ohm" and f <= b and t >= a}, key=int)
            if "ohm" in srcs and r:
                p["O"] = int(r[0])
            feats.append((a, b, p, gj, area))
    names.fix([f[2] for f in feats])
    for a, b, p, _, area in feats:
        held["parts"][p["NAME"]].append((a, b, area))
        held["wholes"][p["SUBJECTO"]].append((a, b, area))
    feats = [f[:4] for f in feats]

    extents(held)

    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    tmp = WORK / "era"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    spans = [(x, y, cls, wkb) for (cls, wkb), ss in lines.items() for x, y in ss]
    changes = sorted([y for a, b, _, _ in feats for y in (a, b + 1)] + [y for x, z, _, _ in spans for y in (x, z + 1)])
    cuts = [from_hist(c) for c in CUTS]
    todo, done = [(a, z - 1) for a, z in zip(cuts, cuts[1:])], []
    with Pool(3) as pool:
        while todo:
            for a, z in todo:
                write(tmp, a, z, feats, spans)
            again = []
            for (a, z), size in pool.imap_unordered(topo, [(a, z, True) for a, z in todo]):
                inside = changes[bisect.bisect_right(changes, a):bisect.bisect_right(changes, z)]
                half = inside[len(inside) // 2] if inside else a
                if size > HEAVY and z - a > 4 and a < half <= z:
                    again += [(a, half - 1), (half, z)]
                else:
                    done.append((a, z, size))
            todo = again
        done.sort()
        sizes = {(a, z): size for (a, z), size in pool.imap_unordered(topo, [(a, z, False) for a, z, _ in done])}
    for i, (a, z, size) in enumerate(done):
        for kind in ("", "_detail"):
            shutil.move(tmp / f"{a}{kind}.json", OUT / f"era_{i:02d}{kind}.json")
        print(f"  era_{i:02d} {show(a)} to {show(z)}: {size // 1000} KB, detail {sizes[(a, z)] // 1000} KB", flush=True)

    years = {FIRST} | {y for y in changes if FIRST <= y <= LAST}
    era = lambda y: f"era_{max(i for i, d in enumerate(done) if d[0] <= y):02d}.json"
    (OUT / "manifest.json").write_text(json.dumps([dict(year=show(y), file=f"borders/{era(y)}#{show(y)}") for y in sorted(years)]))
    print(len(feats), "shapes;", len(years), "years in which the map changes")


def write(tmp, a, z, feats, spans):
    with open(tmp / f"{a}_b.json", "w") as f:
        f.write('{"type":"FeatureCollection","features":[' + ",\n".join(
            f'{{"type":"Feature","properties":{json.dumps(p, ensure_ascii=False)},"geometry":{gj}}}' for x, y, p, gj in feats if x <= z and y >= a) + "]}")
    by = collections.defaultdict(list)
    for x, y, cls, wkb in spans:
        if x <= z and y >= a:
            by[(cls, max(x, a), min(y, z))].append(wkb)

    def joined(cls, ws):
        g = shapely.line_merge(shapely.multilinestrings([shapely.from_wkb(ws)])[0])
        # a border known to 25 km is drawn as a band that wide; the small zigzags inside the band only make it bristle
        return shapely.simplify(g, 0.06) if cls == 0 else g
    with open(tmp / f"{a}_l.json", "w") as f:
        f.write('{"type":"FeatureCollection","features":[' + ",\n".join(
            f'{{"type":"Feature","properties":{json.dumps(dict(D=c, FROM=show(x), TO=show(y)))},"geometry":{shapely.to_geojson(joined(c, ws))}}}' for (c, x, y), ws in by.items()) + "]}")


def topo(job):
    a, z, light = job
    d = WORK / "era"
    out = d / f"{a}{'' if light else '_detail'}.json"
    subprocess.run(["node", "--max-old-space-size=4000", str(ROOT / "node_modules/.bin/mapshaper"), "-i", str(d / f"{a}_b.json"), str(d / f"{a}_l.json"), "combine-files",
                    *(["-simplify", "dp", f"interval={LIGHT}", "keep-shapes", "no-repair", "target=*"] if light else []),
                    "-rename-layers", "b,l", "target=*",
                    "-o", str(out), "format=topojson", "target=*", f"quantization={18000 if light else 360000}"], check=True, capture_output=True)
    return (a, z), len(gzip.compress(out.read_bytes(), 6))


if __name__ == "__main__":
    main()
