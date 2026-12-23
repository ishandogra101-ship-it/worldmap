"""The first year any source records anyone on each remote island.

New Zealand is blank in 800 for a different reason than the Sahara: nothing in any
source shows people there yet. This finds the groups of islands more than FAR from
any continent and the earliest people, dated site, city or state on each. It says
what the sources know, not that the island was empty before.

Where the earliest record is a state, nothing is concluded. Our first record of
Tahiti is a French colony, which says when France came and not when people did.
"""
import json, pickle
import numpy as np
import shapely
import shapely.geometry
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from common import BASEMAP_YEARS, ROOT, SRC, WORK, basemap_year, from_hist, km2, show

FAR = 100     # km. Islands closer than this to each other, or to a continent, count as one place


def main():
    parts = []
    for f in ("land", "minor_islands"):
        for x in json.loads((SRC / f"ne/{f}.geojson").read_text())["features"]:
            parts += [p for p in shapely.get_parts(shapely.make_valid(shapely.simplify(shapely.geometry.shape(x["geometry"]), 0.02))) if p.geom_type == "Polygon"]
    parts = np.array(parts, dtype=object)
    xy, i = shapely.get_coordinates(shapely.segmentize(parts, 0.25), return_index=True)
    lon, lat = np.radians(xy).T
    ball = 6371 * np.column_stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
    _, one = np.unique(np.column_stack([np.round(ball / 15), i]), axis=0, return_index=True)   # a point every 15 km is enough here
    pairs = cKDTree(ball[one]).query_pairs(FAR, output_type="ndarray")
    a, b = i[one][pairs].T
    n, group = connected_components(coo_matrix((np.ones(len(a)), (a, b)), shape=(len(parts), len(parts))), directed=False)

    size = np.bincount(group, weights=[km2(p) for p in parts])
    out = []
    isles = [g for g in range(n) if 100 < size[g] < 2_000_000]
    home = {g: shapely.union_all(shapely.buffer(parts[group == g], 0.1)) for g in isles}
    tree = shapely.STRtree([home[g] for g in isles])
    first = {g: (9999, "", False) for g in isles}

    def seen(geoms, years, what, proof=True):
        for k, j in zip(*tree.query(geoms, predicate="intersects")):
            g = isles[j]
            if years[k] < first[g][0]:
                first[g] = (years[k], what[k], proof)

    c = pickle.load(open(WORK / "chosen.pkl", "rb"))
    states = [s for k in ("cshapes", "ohm", "clio") for s in c[k]]
    seen([s["geom"] for s in states], [s["f"] for s in states], [s["name"] for s in states], proof=False)
    folk = pickle.load(open(WORK / "peoples.pkl", "rb"))
    lived = [k["kind"] != "land" for k in folk]
    for yes in (True, False):
        pick = [k for k, v in zip(folk, lived) if v == yes]
        seen([k["g"] for k in pick], [k["f"] for k in pick], [k["name"] for k in pick], proof=yes)
    for y in BASEMAP_YEARS:                  # every name on the peoples maps, the ones we do not draw included
        rows = [f for f in json.loads((SRC / f"peoples/{y}.geojson").read_text())["features"] if f["geometry"] and f["properties"].get("NAME")]
        seen(shapely.make_valid([shapely.geometry.shape(f["geometry"]) for f in rows]), [basemap_year(y)] * len(rows), [f["properties"]["NAME"].strip() for f in rows], proof=False)
    sites = json.loads((WORK / "sites.json").read_text())["first"]
    seen(shapely.points([s[:2] for s in sites]), [s[2] for s in sites], ["a radiocarbon date"] * len(sites))
    cities = json.loads((ROOT / "public/data/cities.json").read_text())
    seen(shapely.points([(e["lng"], e["lat"]) for e in cities]), [from_hist(e["startYear"]) for e in cities], [e["name"] for e in cities])

    for g in isles:
        y, what, proof = first[g]
        if y <= from_hist(-3000) or not proof:
            continue
        shape = shapely.simplify(shapely.union_all(shapely.buffer(parts[group == g], 0.15)), 0.1)
        rings = [[[round(x, 1), round(v, 1)] for x, v in p.exterior.coords] for p in shapely.get_parts(shape)]
        out.append(dict(first=show(int(y)), what=what, rings=rings))
        c0 = shape.centroid
        print(f"{size[g]:10,.0f} km2 at {c0.y:4.0f},{c0.x:4.0f}: {show(int(y))} {what}")
    (ROOT / "public/data/sites/first.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
