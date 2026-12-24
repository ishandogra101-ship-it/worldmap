"""Which lakes stood on the ground in which years.

  .cache/venv/bin/python -I scripts/app/lakes.py <folder with the sources> <out: public/data/look/lakes.json>

The folder holds, from Natural Earth 1:10m, ne_10m_lakes.geojson and ne_10m_lakes_historic.geojson, and four
answers from query.wikidata.org: reservoirs.csv (dams and reservoirs with a place and a year of building),
kinds.csv (every reservoir with a place), lakes.csv (the dates of the lakes that Natural Earth links to) and
types.csv (what kind of water each of those is). polders.json holds the outlines of six Dutch
municipalities, relations 2896333 to 2896338 of OpenHistoricalMap ("out geom"), from the Dutch national register.

A lake gets a first year only from a source:
  1. Natural Earth's own year for the dam, for what it calls a reservoir.
  2. the year Wikidata gives for that same lake, if it calls it a reservoir or gives just one modern year.
  3. a dated reservoir or dam of Wikidata in it or beside it, for what Natural Earth calls a reservoir, and for a
     lake it has no name for where Wikidata puts a reservoir, as with the lake behind Pong Dam.
  4. facts/water.json, where each line has its own link.
A reservoir with no year is left out until 2004, when the satellite photograph shows it.
A natural lake with a dam at its mouth stays: the lake was there before the dam. That is a lake which Wikidata
calls a lake and not a reservoir, unless its own name says that people made it.
"""
import csv
import json
import re
import sys
from pathlib import Path

import shapely
from shapely.geometry import LineString, mapping, shape
from shapely.ops import polygonize, unary_union

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
FACTS = Path(__file__).resolve().parents[2] / "facts/water.json"
PHOTO = 2004
rows = lambda f: list(csv.DictReader(open(SRC / f, encoding="utf8")))
qid = lambda u: u.rsplit("/", 1)[-1]


def points(f):
    out = []
    for r in rows(f):
        m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r["c"])
        if m:
            out.append((shapely.Point(float(m[1]), float(m[2])), qid(r["i"]), int(r["y"]) if r.get("y") else None))
    return out


def until(text):
    """'late 1950s' to 1959, 'early 1960s' to 1963: the last year the source can mean."""
    m = re.search(r"(early|mid|late)?\s*(\d{4})s", text)
    return int(m[2]) + {"early": 3, "mid": 6, "late": 9}.get(m[1] or "late", 9)


facts = {f["name"]: f for f in json.loads(FACTS.read_text())}
dams, basins = points("reservoirs.csv"), points("kinds.csv")
damtree, basintree = shapely.STRtree([d[0] for d in dams]), shapely.STRtree([b[0] for b in basins])
basin = {b[1] for b in basins}
said = {}
for r in rows("lakes.csv"):
    e = said.setdefault(qid(r["i"]), {"res": r["res"] == "true", "from": set()})
    if r["d"] and r["p"].endswith(("P571", "P1619", "P729")):
        e["from"].add(int(re.match(r"-?\d+", r["d"])[0]))

kinds = {}
for r in rows("types.csv"):
    kinds.setdefault(qid(r["i"]), set()).add(r["tn"])
MADE = re.compile(r"reservoir|réservoir|artificial|represa|embalse|presa|dam\b|baraj|shuiku|tekoj|hydroelectric", re.I)


def natural(p, name):
    k = kinds.get(p.get("wikidataid") or "")
    return bool(k) and any("lake" in t for t in k) and not any(MADE.search(t) for t in k) and not MADE.search(name)


out, why = [], []
for x in json.loads((SRC / "ne_10m_lakes.geojson").read_text())["features"]:
    p, g = x["properties"], shapely.make_valid(shape(x["geometry"]))
    name, w = p.get("name") or "", said.get(p.get("wikidataid") or "", {"res": False, "from": set()})
    built, how = None, ""
    dam_lake = p["featurecla"] == "Reservoir" and not natural(p, name)
    fact = facts.get(name) or next((f for f in facts.values() if "at" in f and g.contains(shapely.Point(f["at"]))), None)
    if fact:
        built, how = fact["from"], "facts/water.json"
    elif dam_lake and p["year"] > 0:
        built, how = int(p["year"]), "Natural Earth"
    elif len(w["from"]) == 1 and min(w["from"]) > 1000 and (w["res"] or dam_lake or min(w["from"]) > 1900):
        built, how = min(w["from"]), "Wikidata, the lake"
    elif dam_lake or (not name and any(basins[i][0].distance(g) < .01 for i in basintree.query(g.buffer(.02)))):
        near = [(d[1] not in basin, d[0].distance(g), d[2], d[1]) for d in (dams[i] for i in damtree.query(g.buffer(.09))) if d[0].distance(g) < .08 and 1000 < d[2] <= PHOTO]
        if near:
            near.sort()                                 # the reservoir itself before its dam, then the nearest
            built, how = near[0][2], f"Wikidata, {near[0][3]}"
        else:
            built, how = PHOTO, "no year in any source"
    if built is None and g.area < .04:
        continue
    g = shapely.set_precision(shapely.make_valid(g.simplify(.003)), .001)
    if g.is_empty:
        continue
    props = {} if built is None else {"f": built}
    if name in ("North Aral Sea", "South Aral Sea"):
        props = {"f": 1988}                              # until the next outline we have. Nobody gives us an outline between then and the 1950s
    out.append({"type": "Feature", "properties": props, "geometry": mapping(g)})
    if built is not None:
        why.append((round(g.area, 2), name or p.get("note") or "", p["featurecla"], built, how, tuple(round(v, 1) for v in g.representative_point().coords[0])))

# land that was water: the polders of the Zuiderzee, cut out by the municipalities that were founded on them
towns = {}
for r in json.loads((SRC / "polders.json").read_text())["elements"]:
    ways = [LineString([(q["lon"], q["lat"]) for q in m["geometry"]]) for m in r["members"] if m["type"] == "way" and m.get("geometry")]
    towns[r["tags"]["name"]] = unary_union(list(polygonize(unary_union(ways))))
now = unary_union([shape(f["geometry"]) for f in out if f["properties"].get("f") == facts["IJsselmeer"]["from"]])
for f in facts.values():
    if "until" in f:
        g = unary_union([towns[n] for n in f["places"]]).difference(now)
        out.append({"type": "Feature", "properties": {"f": f["from"], "t": f["until"]}, "geometry": mapping(shapely.set_precision(shapely.make_valid(g.simplify(.002)), .001))})
        why.append((round(g.area, 2), f["name"], "polder", f"{f['from']} until {f['until']}", "facts/water.json", ()))

for x in json.loads((SRC / "ne_10m_lakes_historic.geojson").read_text())["features"]:
    p = x["properties"]
    last = 1987 if p["name"] == "Aral Sea" else until(p["date"])   # until the next outline we have
    out.append({"type": "Feature", "properties": {"t": last}, "geometry": mapping(shapely.set_precision(shapely.make_valid(shape(x["geometry"]).simplify(.003)), .001))})
    why.append((0, p["name"], "historic", f"until {last}", "Natural Earth: " + p["date"], ()))

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"type": "FeatureCollection", "features": out}, separators=(",", ":")))
print(len(out), "lakes,", sum("f" in f["properties"] for f in out), "with a first year,", OUT.stat().st_size // 1024, "KB")
for r in sorted(why, key=lambda r: -r[0])[: int(sys.argv[3]) if len(sys.argv) > 3 else 0]:
    print(*r, sep=" | ")
