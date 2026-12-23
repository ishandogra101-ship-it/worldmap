"""Homelands of named peoples, from historical-basemaps, one file per map year.

The source gives a name and an outline for a year. It does not say how long the
people lived there, and it mixes peoples with states, modern reservations and
broad labels such as "savanna hunter-gatherers". Every name is checked by rule
against Wikidata, and every outline is only shown for as long as the source
itself supports it.
"""
import collections, csv, gzip, json, multiprocessing, os, pickle, re, shutil, subprocess
import numpy as np
import shapely
import shapely.geometry
from common import BASEMAP_YEARS, LAST, ROOT, SRC, WORK, basemap_year, from_hist, km2, show
from peoples_names import CATS, CLASSES, ENDINGS, FOUND, ITEMS, ids_of, plain, variants

OUT = ROOT / "public/data/peoples"
LONGEST = 110         # years. After 500 BC no two of the maps that show peoples in detail are further apart than this
SAME = 0.5            # share of ground two outlines must have in common to be the same homeland
BROAD = 3_500_000     # km2. No single nation's homeland on these maps is larger
REACH = 0.3           # degrees. The source's own coast is off by about this much, so shapes are grown to the real one
ORGANISED = re.compile(r"\b(Reservation|Reserve|Treaty|Tribal|Tribes? of|Confederated|Council|Community|Society|Association|Rancheria|Settlement|First Nations?|Nation|Band)\b", re.I)
WAY = re.compile(r"\b(hunters?|gatherers?|hunter-gatherers?|foraging|foragers?|fishers?|fichers?|fishing|farmers?|herders?|pastoralists?|nomads?|nomadic|cultures|tribes|peoples|speakers?|city-states|chiefdoms|chieftainships|states|kingdoms|principalities|khanates|emirates|sultanates)\b", re.I)
STATELY = re.compile(r"\b(empire|kingdom|sultanate|khanate|emirate|caliphate|duchy|principality|republic|dynasty|confederacy|confederation|colony|viceroyalty|princely|commonwealth|horde|imperial|khaganate|raj|city-states|states|kingdoms|principalities|khanates|emirates|sultanates|chiefdoms|state|colon(y|ies)|territor(y|ies)|dependencies|shogunate|and Ireland|and Ladakh)\b|\((UK|FR|GB|Spain|Portugal|Dutch|Egypt)\)", re.I)
MIXED = re.compile(r"african diaspora|\bafro-|\bmaroons?\b|m[ée]tis|multiracial|mixed[- ](race|ancestry)|creole peoples|people of (black )?african descent", re.I)
FORMED = "a people of African or mixed descent in the Americas, so formed after 1492"
PEOPLE_ROOT = {"Q41710", "Q133311", "Q103817", "Q2472587", "Q4204501"}     # ethnic group, tribe, indigenous peoples, people, historical ethnic group
CULTURE_ROOT = {"Q465299", "Q28171280", "Q1792379"}                        # archaeological culture, ancient civilisation, civilisation type
STATE_ROOT = {"Q7275", "Q6256", "Q3024240", "Q1048835", "Q56061", "Q82794", "Q486972", "Q23442", "Q5107"}   # state, country, historical country, political or administrative unit, region, settlement, island, continent
COLONY = {"Q133156", "Q161243", "Q10864048", "Q515", "Q5119"}               # colony, dependency, first-level unit, city, capital
REALM = {"Q3024240", "Q417175", "Q48349", "Q1250464", "Q7269", "Q164950", "Q133442"}      # historical country, kingdom, empire, realm, monarchy, dynasty, city-state
RECENT = 1900
BODY_ROOT = {"Q43229"}                                                      # organisation

G = {}


def above(q, seen=None):
    seen = seen if seen is not None else set()
    if q not in seen:
        seen.add(q)
        for k in ids_of(G["classes"].get(q, {}), "P279"):
            above(k, seen)
    return seen


def sort_of(q):
    """people, culture, state, body or None, from what Wikidata says the item is."""
    if q not in G["sorts"]:
        it = G["items"].get(q, {})
        direct = ids_of(it, "P31")
        up = set().union(*(above(k) for k in direct)) if direct else set()
        G["sorts"][q] = ("culture" if up & CULTURE_ROOT else "people" if up & PEOPLE_ROOT else "state" if up & (STATE_ROOT | {"Q164950"}) else "body" if up & BODY_ROOT else None)
    return G["sorts"][q]


def year_range(v):
    """The earliest and latest year a Wikidata date can mean. '16th century' is 1501 to 1600."""
    y = from_hist(int(v["time"][:v["time"].index("-", 1)]))
    p = v.get("precision", 0)
    if p >= 9:
        return y, y
    if p == 8:
        return y // 10 * 10, y // 10 * 10 + 9
    if p == 7:
        c = (y - 1) // 100
        return c * 100 + 1, c * 100 + 100
    if p == 6:
        c = (y - 1) // 1000
        return c * 1000 + 1, c * 1000 + 1000
    return None


def lived(q):
    """Earliest possible beginning and latest possible end, None where Wikidata has no date."""
    c = G["items"].get(q, {}).get("claims", {})

    def ends(props, pick, side):
        rs = [r for p in props for s in c.get(p, []) if s["rank"] != "deprecated" and isinstance(s["v"], dict) and "time" in s["v"] and (r := year_range(s["v"]))]
        return pick(r[side] for r in rs) if rs else None
    return ends(("P571", "P580"), min, 0), ends(("P576", "P582"), max, 1)


def match(name):
    """The Wikipedia article a name leads to, taking a people before a culture before a state."""
    if name not in G["match"]:
        best = None
        outer = plain(re.sub(r"\(.*?\)", " ", name))
        for v in variants(name):
            # in "Florida (Spain)" the brackets say who held it, not what it is
            holder = plain(v) in G["countries"] and plain(v) != plain(name) and plain(v) != outer
            v = re.sub(r"[#<>\[\]{}|_]", " ", v).strip()
            for end in ENDINGS:
                q = G["found"].get(v + end)
                k = q and sort_of(q)
                if k and not (holder and k in ("state", "body")):
                    rank = {"people": 0, "culture": 1, "state": 2, "body": 3}[k]
                    if STATELY.search(name):
                        rank = {"state": 0, "culture": 1, "people": 2, "body": 3}[k]
                    if best is None or rank < best[0]:
                        best = (rank, q, k)
        G["match"][name] = best and best[1:]
    return G["match"][name]


def modern_name(name):
    """A reservation, a council, or a name with a present-day state or province after it."""
    tag = re.findall(r"\(([^)]*)\)", name)
    return bool(ORGANISED.search(name)) or any(plain(t) in G["provinces"] for t in tag)


def taken_by_states(g, year):
    now = [o["geom"] for o in G["states"] if o["f"] <= year <= o["t"] and o["geom"].intersects(g)]
    return shapely.intersection(shapely.union_all(now), g).area / g.area if now else 0


def judge(name, year, area, g=None):
    """-> (kind, Wikidata id, reason). kind None means the outline is refused for the reason given."""
    if not name:
        return None, None, "the source gives no name"
    if modern_name(name):
        return None, None, "a present-day reservation or organisation"
    if year <= 1492 and MIXED.search(name):
        return None, None, FORMED
    if WAY.search(name) and not re.search(r"empire|republic", name, re.I):
        return "broad", None, None
    q, k = match(name) or (None, None)
    a, b = lived(q) if q else (None, None)
    if k in ("state", "body") and name in G["homelands"]:
        # The undated homelands list names peoples. A town, a county or a band council
        # called after them is a namesake and proves nothing, unless it is itself recent
        # ground, such as Nunatsiavut, set up in 2005.
        if k == "state" and a is not None and a > RECENT:
            return None, q, "a present-day region"
        q = k = a = b = None
    if k == "people" and a is not None and a > RECENT:
        a = None                   # the year their modern government was recognised, not the year the people began
    if k == "people" and year <= 1492 and any(MIXED.search(c) for c in G["cats"].get(G["items"][q].get("wp"), [])):
        return None, q, FORMED
    if a is not None and a > year:
        return None, q, "Wikidata says it began later"
    if b is not None and b < year:
        return None, q, "Wikidata says it had ended"
    if k == "body":
        return None, q, "Wikidata knows the name only as something else"
    if k == "state" or (not k and STATELY.search(name)):
        if any(f <= year <= t for f, t in G["drawn"][plain(name)] + G["drawn ids"][q]):
            return None, q, "a state the border layer draws that year"
        if a is None or b is None:
            return None, q, "a state or region with no start and end date to check against"
        if set().union(*(above(x) for x in ids_of(G["items"][q], "P31"))) & COLONY:
            return None, q, "a colony, province or town: the border layer shows who held it"
        if ids_of(G["items"][q], "P31") and not set().union(*(above(x) for x in ids_of(G["items"][q], "P31"))) & REALM:
            return None, q, "a state or region with no start and end date to check against"
        if area > BROAD:
            return None, q, "a state too large to take from one rough outline"
        if g is not None and taken_by_states(g, year) > SAME:
            return None, q, "a state on land the border layer gives to others"
        return "land", q, None
    if not k and plain(name) in G["countries"]:
        return None, q, "a country's name with no second source"
    if area > BROAD:
        return "broad", q, None
    return ("culture" if k == "culture" or re.search(r"\b(culture|complex|focus)\b", name, re.I) else "people"), q, None


def load():
    G.update(found=json.loads(FOUND.read_text()), items=json.loads(ITEMS.read_text()), classes=json.loads(CLASSES.read_text()), sorts={}, match={}, cats=json.loads(CATS.read_text()) if CATS.exists() else {})
    rows = csv.DictReader(open(SRC / "sites/p3k14c.csv", encoding="utf-8", errors="replace"))
    # the radiocarbon table spells out every US state and Canadian province it covers
    G["provinces"] = {plain(r["Province"]) for r in rows if r["Country"] in ("USA", "Canada") and r["Province"]} | {"bc"}
    # which years the border layer already draws a state in, by name and by Wikidata id
    G["drawn"], G["drawn ids"] = collections.defaultdict(list), collections.defaultdict(list)
    chosen = pickle.load(open(WORK / "chosen.pkl", "rb"))
    G["states"] = [o for k in ("cshapes", "ohm", "clio") for o in chosen[k]]
    for o in (o for k in ("cshapes", "ohm", "clio") for o in chosen[k]):
        G["drawn"][plain(o["name"] or "")].append((o["f"], o["t"]))
        if o.get("qid"):
            G["drawn ids"][o["qid"]].append((o["f"], o["t"]))
    maps = []
    for n in BASEMAP_YEARS:
        rows = []
        for f in json.loads((SRC / f"peoples/{n}.geojson").read_text())["features"]:
            if not f["geometry"]:
                continue
            g = shapely.make_valid(shapely.geometry.shape(f["geometry"]))
            g = shapely.union_all([p for p in shapely.get_parts(shapely.get_parts(g)) if p.geom_type == "Polygon"])
            if not g.is_empty:
                name = re.sub(r"\s+", " ", f["properties"].get("NAME") or "").strip()
                rows.append([name if plain(name) else "", g])
        maps.append((basemap_year(n), rows))
    # the last maps are of today's countries, so their names say which labels are countries
    G["countries"] = {plain(n) for y, rows in maps if y >= 1900 for n, _ in rows if n}
    # "M?ori": a letter lost in the source's own file, put back where another of its names fits the gap
    whole = {n for _, rows in maps for n, _ in rows if n and "?" not in n}
    for _, rows in maps:
        for row in rows:
            if "?" in row[0]:
                fit = {plain(n): n for n in sorted(whole) if re.fullmatch(re.escape(plain(row[0].replace("?", "\0"))).replace("\\ ", ".").replace("\\\0", "."), plain(n))}
                if len(fit) == 1:
                    row[0] = next(iter(fit.values()))
    # one map, 1492, is made from a list of homelands that carries no dates: the names no other map has
    seen = collections.defaultdict(set)
    for y, rows in maps:
        for n, _ in rows:
            seen[n].add(y)
    G["homelands"] = {n for n, ys in seen.items() if ys == {1492}}
    return maps


def grow(rows):
    """Out to the real coast: each shape takes the ground within reach that no other shape on its own map claims."""
    geoms = np.array([shapely.simplify(g, 0.01) for _, g in rows], dtype=object)
    geoms = shapely.make_valid(geoms)
    tree, out = shapely.STRtree(geoms), []
    for i, g in enumerate(geoms):
        big = shapely.buffer(g, REACH, quad_segs=2)
        near = [j for j in tree.query(big, predicate="intersects") if j != i]
        ring = shapely.difference(big, g)
        if near:
            ring = shapely.difference(ring, shapely.union_all(geoms[near]))
        out.append(unspike(shapely.simplify(shapely.union_all([g, ring]), 0.015)))
    return out


def unspike(g):
    """Without the needle-thin points the step above can leave, which draw as stray lines."""
    out = []
    for p in shapely.get_parts(g):
        q = shapely.buffer(shapely.buffer(p, -0.03, join_style="mitre"), 0.03, join_style="mitre")
        out.append(p if q.is_empty or q.area < 0.9 * p.area else shapely.intersection(q, shapely.buffer(p, 0.001)))
    whole = shapely.make_valid(shapely.set_precision(shapely.union_all(out), 0.001))
    solid = shapely.union_all([p for p in shapely.get_parts(shapely.get_parts(whole)) if p.geom_type == "Polygon"])
    return g if solid.is_empty else solid


def main():
    maps = load()
    note, kept = collections.defaultdict(list), []
    judged = []
    for y, rows in maps:
        js = [judge(n, y, km2(g), g) for n, g in rows]
        judged.append(js)
        for (n, g), (k, q, why) in zip(rows, js):
            note[why or k].append((show(y), n, round(km2(g)), q))

    with multiprocessing.get_context("fork").Pool(os.cpu_count()) as pool:      # the slow part, one map per worker
        grown = pool.map(grow, [rows for _, rows in maps], chunksize=1)
    for i, (y, rows) in enumerate(maps):
        later = maps[i + 1:]
        good = [j for j, v in enumerate(judged[i]) if v[0]]
        if not good:
            continue
        full = grown[i]
        for j in good:
            name, g = rows[j]
            kind, q, _ = judged[i][j]
            size, end = g.area, None
            for z, (y2, rows2) in enumerate(later, i + 1):
                hit = G.setdefault("trees", {}).setdefault(z, shapely.STRtree([r[1] for r in rows2])).query(g, predicate="intersects")
                same = [h for h in hit if rows2[h][0] == name and shapely.intersection(rows2[h][1], g).area > SAME * min(size, rows2[h][1].area)]
                if same:                       # the next map draws it too, so the source vouches for both ends
                    end = y2 - 1
                    break
                if y2 > y + LONGEST:
                    end = y + LONGEST
                    break
                share = collections.Counter()
                for h in hit:
                    k2 = "blank" if not rows2[h][0] else "broad" if judged[z][h][0] == "broad" else "named"
                    share[k2] += shapely.intersection(rows2[h][1], g).area / size
                # a later map that only says "hunter-gatherers" here knows less, not something else
                if kind == "broad" or share["broad"] < SAME:
                    end = y2 - 1
                    break
            if end is None:                    # no later map at all: the source has stopped looking
                end = y + LONGEST if later else y
            end = min(end, LAST)
            if q:                              # never past the end Wikidata gives
                b = lived(q)[1]
                if b is not None:
                    end = min(end, b)
            if end >= y:
                kept.append(dict(f=y, t=end, name=name, kind=kind, q=q, g=full[j], maps=[show(y)], src="h"))
        print(show(y), "kept", len(good), "of", len(rows), flush=True)

    # peoples OpenHistoricalMap draws with its own dates; the border step set them aside because they are not states
    aside = {(r[0], r[1], r[2]) for r in json.loads((WORK / "decisions.json").read_text())["refused"] if r[-1].startswith("Wikidata calls it a people")}
    for o in pickle.load(open(WORK / "sources.pkl", "rb"))["ohm"]:
        if (o["name"], o["f"], o["t"]) in aside and o["t"] >= from_hist(-3000):
            it = G["items"].get(o["qid"]) or json.loads((WORK / "wikidata.json").read_text()).get(o["qid"], {})
            kinds = {s["v"]["id"] for s in it.get("claims", {}).get("P31", []) if isinstance(s["v"], dict) and "id" in s["v"]}
            kind = "culture" if kinds & CULTURE_ROOT else "people" if kinds & {"Q41710", "Q12885585"} else "land"
            kept.append(dict(f=max(o["f"], from_hist(-3000)), t=o["t"], name=o["name"], kind=kind, q=o["qid"], wp=it.get("wp"), g=shapely.simplify(o["geom"], 0.01), maps=[], src="o", ohm=o["id"][1:].split(".")[0]))
            note["dated by OpenHistoricalMap"].append((show(o["f"]), o["name"], round(km2(o["geom"])), o["qid"]))

    # one record where consecutive maps repeat the same outline
    merged, last = [], {}
    for k in sorted(kept, key=lambda k: k["f"]):
        p = last.get((k["name"], k["src"]))
        if p and k["src"] == "h" and p["t"] == k["f"] - 1 and p["kind"] == k["kind"] and shapely.intersection(p["g"], k["g"]).area > 0.97 * shapely.union(p["g"], k["g"]).area:
            p["t"], p["maps"] = k["t"], p["maps"] + k["maps"]
            continue
        merged.append(k)
        last[(k["name"], k["src"])] = k
    for i, k in enumerate(merged):
        c = shapely.maximum_inscribed_circle(max(shapely.get_parts(k["g"]), key=lambda p: p.area), tolerance=0.1)
        k["at"] = [round(v, 3) for v in shapely.get_coordinates(c)[0]]
        k["km2"] = round(km2(k["g"]))
    pickle.dump(merged, open(WORK / "peoples.pkl", "wb"))
    (WORK / "peoples_note.json").write_text(json.dumps(note, ensure_ascii=False))
    publish(merged)
    for k, v in sorted(note.items(), key=lambda kv: -len(kv[1])):
        print(f"{len(v):6d} {k}")


def publish(merged):
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    tmp = WORK / "peoples_era"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    cuts = [basemap_year(n) for n in BASEMAP_YEARS] + [LAST + 1]
    index = []
    jobs = []
    for a, z in zip(cuts, cuts[1:]):
        live = [k for k in merged if k["f"] < z and k["t"] >= a]
        if not live:
            continue
        name = f"peoples_{len(index):02d}"
        with open(tmp / f"{name}.json", "w") as f:
            f.write('{"type":"FeatureCollection","features":[' + ",\n".join(
                f'{{"type":"Feature","properties":{json.dumps(props(k), ensure_ascii=False)},"geometry":{shapely.to_geojson(k["g"])}}}' for k in sorted(live, key=lambda k: -k["km2"])) + "]}")
        jobs.append(subprocess.Popen(["node", str(ROOT / "node_modules/.bin/mapshaper"), "-i", str(tmp / f"{name}.json"), "-rename-layers", "p", "-o", str(OUT / f"{name}.json"), "format=topojson", "quantization=36000"], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE))
        index.append({"from": show(a), "to": show(z - 1), "file": f"peoples/{name}.json"})
        if len(jobs) % 4 == 0:
            [j.wait() for j in jobs]
    for j in jobs:
        if j.wait():
            raise SystemExit(j.stderr.read().decode()[-800:])
    (OUT / "index.json").write_text(json.dumps(index))
    for r in index:
        b = (ROOT / "public/data" / r["file"]).read_bytes()
        print(r["from"], r["to"], len(gzip.compress(b, 6)) // 1000, "KB sent")


def props(k):
    it = G["items"].get(k["q"] or "", {})
    p = dict(N=k["name"], K=k["kind"], FROM=show(k["f"]), TO=show(k["t"]), A=k["km2"], X=k["at"][0], Y=k["at"][1])
    if k["maps"]:
        p["M"] = ",".join(map(str, k["maps"]))
    if k.get("ohm"):
        p["O"] = int(k["ohm"])
    if k["name"] in G["homelands"]:
        p["U"] = 1                 # the source gives no date for this one
    if k["q"]:
        p["Q"] = k["q"]
        wp = it.get("wp") or k.get("wp")
        if wp:
            p["WP"] = wp
        label = it.get("label")
        if label and plain(label) != plain(k["name"]) and k["kind"] in ("people", "culture"):
            p["EN"] = label
    return p


if __name__ == "__main__":
    main()
