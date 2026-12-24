"""Decide which source draws which state, by comparing the sources.

No list of corrections. Every decision here is a rule applied to every shape,
and every decision is counted and written to the report.
"""
import collections, hashlib, json, pickle, re
from multiprocessing import Pool
import numpy as np
import shapely
import rules2
from common import LAST, WORK, from_hist, iso, km2, ohm_tags
from sources import GRID, polygons

FROM_CSHAPES = 1886   # first year CShapes covers
LOOK = 100            # the longest gap between two of its looks at which a recorded year in between is trusted
STEP = 10             # Cliopatria looks at the world every few years; a start this late is its sampling, not a disagreement
MODERN = 1500         # from here on, maps drew claims to land nobody from the claiming state had seen
HELD = 0.7            # share of an outline a second source must also record as held by someone
SAME = 0.5            # overlap (intersection over union) at which two outlines are the same state
ALONE = 500_000       # km². After 1500, a larger state than this needs a second source
STILL = 75            # years one outline may stand for a state that the second source shows changing
STATIC = 300          # years one unchanged outline may stand without a second source

NOT_STATES = {"Q465299", "Q41710", "Q82794", "Q1970725", "Q12885585", "Q1620908", "Q4835091"}
# archaeological culture, ethnic group, region, natural region, Native American tribe, historical region, territory: when an item is nothing
# but these, it is not a state. Peoples get their own layer.
COLONY_TAGS = {"colony_of", "empire", "part_of:empire", "dependency_of"}
COLONY_TYPES = {"colony", "viceroyalty", "province", "territory", "dominion", "captaincy_general", "crown_colony", "protectorate"}
COLONY_CLASSES = {"Q133156", "Q1351282", "Q20203507", "Q161243", "Q223832", "Q15207445"}   # colony, crown colony, viceroyalty, dependent territory, dominion, fur-trading district
COLONY_WORDS = re.compile(r"\b(colony|colonies|kolonie|viceroyalty|captainc|province of|governorate|territor|dominion)", re.I)

G = {}


def colonial(o):
    t = o["tags"]
    w = G["wd"].get(o["qid"] or "", {})
    kinds = {s["v"]["id"] for s in w.get("claims", {}).get("P31", []) if s["v"]}
    return bool(COLONY_TAGS & set(t)) or t.get("border_type") in COLONY_TYPES or bool(kinds & COLONY_CLASSES) or bool(COLONY_WORDS.search(f"{o['name']} {w.get('label')}"))


def coarse(g):
    return shapely.make_valid(shapely.simplify(g, 0.03))


def years_of(qid):
    """First and last year of a state, only where Wikidata gives one exact year for each."""
    c = G["wd"].get(qid or "", {}).get("claims", {})

    def one(*props):
        for p in props:
            st = [s for s in c.get(p, []) if s["rank"] != "deprecated" and isinstance(s["v"], dict)]
            st = [s for s in st if s["rank"] == "preferred"] or st
            ys = {int(s["v"]["time"][:s["v"]["time"].index("-", 1)]) for s in st if s["v"].get("precision", 0) >= 9}
            if len(ys) == 1:
                return from_hist(ys.pop())
            if ys:
                return None
        return None
    return one("P571", "P580"), one("P576", "P582")


# ------------------------------------------------- Cliopatria against Wikidata
def swap_back(clio, note):
    """A name that leaves its country for a few years, sits on another one, and comes
    back is a slip in the table. The ground takes the name it had before and after.
    """
    by = collections.defaultdict(list)
    for s in clio:
        by[s["name"]].append(s)
    todo = []
    for name, ss in by.items():
        for y in sorted({s["f"] for s in ss}):
            now = [s for s in ss if s["f"] == y]
            end = max(s["t"] for s in now)
            if end - y > STEP:
                continue
            pre, post = [s for s in ss if s["t"] == y - 1], [s for s in ss if s["f"] == end + 1]
            if not pre or not post:
                continue
            for s in now:
                size = s["c"].area
                home = [shapely.union_all([x["c"] for x in xs]) for xs in (pre, post)]
                if any(shapely.intersection(s["c"], h).area > 0.05 * size for h in home):
                    continue
                was = [max((k for k in clio if k["f"] <= t <= k["t"] and shapely.intersects(k["c"], s["c"])), key=lambda k: shapely.intersection(k["c"], s["c"]).area, default=None) for t in (y - 1, end + 1)]
                if None not in was and was[0]["name"] == was[1]["name"] != name and all(shapely.intersection(k["c"], s["c"]).area > 0.5 * size for k in was):
                    todo.append((s, was[0]))
    for s, k in todo:
        note["name put back on its own ground"].append((s["name"], s["f"], s["t"], k["name"]))
    fresh = [{x: k[x] for x in ("name", "qid", "wp", "whole")} for _, k in todo]   # read them all before changing any
    for (s, _), new in zip(todo, fresh):
        s.update(new)


def date_clio(clio, ohm, note):
    """Cliopatria looks at the world every so often. Where Wikidata gives one exact
    year for a start or an end, and that year falls between two of its looks, the
    change happened then and not at the next look.
    """
    runs = collections.defaultdict(list)
    for s in clio:
        runs[(s["name"], s["qid"])].append(s)
    tree = shapely.STRtree([s["c"] for s in clio])
    opens = collections.defaultdict(list)
    for s in clio:
        opens[s["f"]].append(s)
    ended = {}
    for o in ohm:
        if o["qid"]:
            ended[o["qid"]] = max(ended.get(o["qid"], -9999), o["t"] + 1)
    extra, n = [], 0

    def holder_since(first, year):
        """The one record that covers most of this ground in the year before, if it already stood in `year`."""
        for i in tree.query(first["c"], predicate="intersects"):
            k = clio[i]
            if k["f"] <= year and k["t"] >= first["f"] - 1 and shapely.intersection(k["c"], first["c"]).area > 0.5 * first["c"].area:
                return k
        return None

    for (name, qid), ss in runs.items():
        a, b = years_of(qid)
        ss.sort(key=lambda s: s["f"])
        f, t = ss[0]["f"], max(s["t"] for s in ss)
        if a is not None:
            if 0 < f - a <= STEP or (STEP < f - a <= LOOK and holder_since(ss[0], a)):
                for s in [s for s in ss if s["f"] == f]:
                    n += 1
                    extra.append(dict(s, id=f"{s['id']}e{n}", f=a, t=f - 1, early=True))
                note["start moved to the recorded year"] += 1
            elif abs(f - a) > STEP:
                note["disagree"].append((name, "starts", f, a))
            else:
                note["start agrees"] += 1
        if b is not None:
            last = [s for s in ss if s["t"] == t]
            if t >= b > f and t - b > STEP and abs(ended.get(qid, -9999) - b) <= 1:
                # Wikidata and OpenHistoricalMap give the same end: two against one
                for s in ss:
                    s["t"] = min(s["t"], b - 1)
                note["Cliopatria overruled on an end by the other two"].append((name, t, b))
                t = b - 1
            if f < b <= t and (t - b <= STEP or (t - b <= LOOK and b >= max(s["f"] for s in last))):
                # a map year is 31 December, by when a state that ended that year was gone
                for g in last:
                    for k in opens[t + 1]:
                        if k["name"] == name or not shapely.intersects(k["c"], g["c"]):
                            continue
                        born = years_of(k["qid"])[0]
                        if born is not None and born > b:
                            continue
                        took = shapely.intersection(k["geom"], g["geom"], grid_size=GRID)
                        took = polygons(took)
                        if took is not None and took.area > 0.01:
                            n += 1
                            extra.append(dict(k, id=f"{k['id']}x{n}", f=b, t=t, geom=took, c=coarse(took), early=True))
                for s in ss:
                    s["t"] = min(s["t"], b - 1)
                note["end moved to the recorded year"] += 1
            elif abs(t - b) > STEP and t < LAST:
                note["disagree"].append((name, "ends", t, b))
            else:
                note["end agrees"] += 1
        if a is None and b is None:
            note["no single recorded year"] += 1
    return [s for s in clio + extra if s["f"] <= s["t"]]


# ------------------------------------------- OpenHistoricalMap against the rest
def judge(o):
    """How much of this outline Cliopatria also records as held, and which of its states it is."""
    seen, held, best = collections.Counter(), [], collections.defaultdict(list)
    last = min(o["t"], FROM_CSHAPES - 1 if o["f"] < FROM_CSHAPES else 1920, LAST)
    g = coarse(o["geom"])
    size = km2(g)
    for y in sorted({o["f"], (o["f"] + last) // 2, last}):
        near = [G["clio"][i] for i in G["tree"].query(g) if G["clio"][i]["f"] <= y <= G["clio"][i]["t"]]
        by = collections.defaultdict(list)
        for k in near:
            by[(k["name"], k["qid"], k["whole"], k["wp"])].append(k)
        hit = shapely.intersection(shapely.union_all(np.array([k["c"] for k in near], dtype=object)), g) if near else shapely.Polygon()
        held.append(km2(hit) / max(size, 1e-9))
        for key, ks in by.items():
            whole = G["whole"].get((key[0], y))
            if whole is None:
                whole = G["whole"][(key[0], y)] = shapely.union_all(np.array([k["c"] for k in G["named"][key[0]] if k["f"] <= y <= k["t"]], dtype=object))
            inter = km2(shapely.intersection(whole, g))
            best[key].append((inter / max(km2(whole) + size - inter, 1e-9), inter / size, inter / max(km2(whole), 1e-9)))
        seen["n"] += 1
    score = {k: np.sum([x[0] for x in v]) / seen["n"] for k, v in best.items()}
    same = [k for k in best if k[1] and k[1] == o["qid"]]
    like = max(score, key=score.get, default=None)
    m = same[0] if same else like if like and score[like] >= SAME else None
    return o["id"], float(np.mean(held)), m, float(score.get(m, 0)), float(size)


def accept_ohm(ohm, note):
    # slow, and depends only on the two sources, so it is kept between runs
    stamp = hashlib.md5(repr([(o["id"], o["f"], o["t"]) for o in ohm] + [(k["id"], k["f"], k["t"]) for k in G["clio"]]).encode()).hexdigest()
    kept = WORK / "verdicts.pkl"
    verdict = pickle.loads(kept.read_bytes()) if kept.exists() else {}
    if verdict.get("stamp") != stamp:
        with Pool(4) as pool:
            verdict = {v[0]: v[1:] for v in pool.map(judge, [dict(id=o["id"], f=o["f"], t=o["t"], geom=o["geom"], qid=o["qid"]) for o in ohm], chunksize=10)}
        verdict["stamp"] = stamp
        kept.write_bytes(pickle.dumps(verdict))
    old = {o["qid"] for o in ohm if o["qid"] and o["f"] < MODERN}
    out = []
    for o in sorted(ohm, key=lambda o: o["f"]):
        held, m, score, size = verdict[o["id"]]
        o.update(held=held, iou=score, km2=size, match=m)
        a, b = years_of(o["qid"])
        o["claim"] = False
        kinds = {s["v"]["id"] for s in G["wd"].get(o["qid"] or "", {}).get("claims", {}).get("P31", []) if s["v"]}
        if kinds and kinds <= NOT_STATES:
            note["refused"].append((o["name"], o["f"], o["t"], round(size), "Wikidata calls it a people, a culture or a region, not a state"))
            continue
        claims = held < HELD and o["f"] >= MODERN and o["qid"] not in old and (m is not None or size > ALONE or colonial(o))
        if claims:
            if m is None:
                w = G["wd"].get(o["qid"] or "", {})
                G["refused"].append(dict(o, label=o["name"], wp=w.get("wp")))
                note["claim only, not shown"].append((o["name"], o["f"], o["t"], round(size), round(held, 2)))
                continue
            o["claim"] = True
            note["trimmed to what Cliopatria records as held"].append((o["name"], o["f"], o["t"], round(size), round(held, 2)))
        elif held < 0.5 and m is None:
            why = None
            if not o["qid"]:
                why = "one source, and no Wikidata id"
            elif (a is not None and o["f"] < a - 25) or (b is not None and o["t"] > b + 25):
                why = "one source, and Wikidata's dates disagree"
            elif min(o["t"], LAST) - o["f"] > STATIC:
                why = f"one outline for over {STATIC} years, and no second source"
            if why:
                note["refused"].append((o["name"], o["f"], o["t"], round(size), why))
                continue
            note["only OpenHistoricalMap has it"].append((o["name"], o["f"], o["t"], round(size)))
        if m and score < SAME and not o["claim"] and min(o["t"], FROM_CSHAPES) - o["f"] > STILL:
            sizes = collections.defaultdict(float)
            for k in G["named"][m[0]]:
                if k["f"] <= o["t"] and k["t"] >= o["f"]:
                    sizes[k["f"]] += k["c"].area
            if sizes and max(sizes.values()) > 2 * min(sizes.values()):
                note["refused"].append((o["name"], o["f"], o["t"], round(size), f"one outline for over {STILL} years, while Cliopatria shows the state growing or shrinking"))
                continue
        if m and score < SAME and not o["claim"]:
            note["outlines differ"].append((o["name"], o["f"], o["t"], round(score, 2)))
        out.append(o)
    return out


# ------------------------------------------------------------------ CShapes
def load_names():
    """OpenHistoricalMap's states with the years each name was in use, and the box each one fits in."""
    out = []
    for e in ohm_tags():
        t = e["tags"]
        a, b = iso(t.get("start_date")), iso(t.get("end_date"))
        if a is None or "bounds" not in e or (t.get("end_date") and b is None):
            continue
        qid = (t.get("wikidata") or "").split(";")[0] or None
        w = G["wd"].get(qid or "", {})
        name = t.get("name:en") or w.get("label") or t.get("name")
        if not name or not re.match(r"[A-Za-zÀ-ž(]", name):
            continue
        if re.search(r"\b(war|occupation)\b", name, re.I):
            continue   # something that happened to a country, not what it was called
        q = e["bounds"]
        last = LAST if b is None else b[0] if b[1:] == (12, 31) else b[0] - 1
        if last >= FROM_CSHAPES and a[0] <= last:
            out.append(dict(name=re.sub(r"\s*\(\d{4}.*?\)$", "", name), qid=qid, wp=w.get("wp"), f=a[0], t=last, box=(q["minlon"], q["minlat"], q["maxlon"], q["maxlat"])))
    return out


def box_iou(a, b):
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0
    size = lambda r: (r[2] - r[0]) * (r[3] - r[1])
    return w * h / (size(a) + size(b) - w * h)


def same_place(s, o):
    """How well the two boxes fit. A loose fit will do if the names say the same thing."""
    v = box_iou(s["geom"].bounds, o["box"])
    own = s["name"].lower().split(" (")[0].split("/")[0]
    return v if v > 0.6 or (v > 0.15 and re.search(rf"\b{re.escape(own)}$", o["name"].lower())) else 0


def spelled_alike(a, b):
    a, b = a.lower().split(), b.lower().split()
    return len(a) == len(b) > 1 and sum(x != y for x, y in zip(a, b)) == 1 and all(x == y or (len(x) > 5 and x[:5] == y[:5]) for x, y in zip(a, b))


def ohm_name(s, y):
    on = [o for o in s["dated"] if o["f"] <= y <= o["t"]]
    if not on:
        return None
    o = max(on, key=lambda o: same_place(s, o))
    return (o["name"], o["qid"], None, o["wp"])


def name_cshapes(cs, clio, note):
    """CShapes gives one name for all time. Take the name Cliopatria uses for the same ground in that year, if its dates allow."""
    k2 = [k for k in clio if k["t"] >= FROM_CSHAPES]
    tree = shapely.STRtree([k["c"] for k in k2])
    out = []
    for s in cs:
        s["size"], s["dot"] = float(km2(s["geom"])), shapely.point_on_surface(max(shapely.get_parts(s["geom"]), key=lambda p: p.area))
    for s in cs:
        g = coarse(s["geom"])
        size = km2(g)
        near = [k2[i] for i in tree.query(g) if k2[i]["f"] <= s["t"] and k2[i]["t"] >= s["f"]]
        s["dated"] = [o for o in G["names"] if o["f"] <= s["t"] and o["t"] >= s["f"] and same_place(s, o)]
        cuts = sorted({s["f"]} | {y for k in near + s["dated"] for y in (k["f"], k["t"] + 1) if s["f"] < y <= s["t"]})
        units = {n for x in cs if x["f"] <= s["t"] and x["t"] >= s["f"] for n in (x["name"].lower(), x["name"].lower().split(" (")[0])}
        rows = []
        for a, b in zip(cuts, cuts[1:] + [s["t"] + 1]):
            by = collections.defaultdict(list)
            for k in near:
                if k["f"] <= a <= k["t"]:
                    by[(k["name"], k["qid"], k["whole"], k["wp"])].append(k["c"])
            pick, top = None, SAME
            others = [x for x in cs if x is not s and x["f"] <= a <= x["t"] and str(x["owner"]) != str(s["code"])]
            for key, gs in by.items():
                w = shapely.union_all(np.array(gs, dtype=object))
                i = km2(shapely.intersection(w, g))
                v = i / max(km2(w) + size - i, 1e-9)
                if v < top:
                    continue
                lab = (G["wd"].get(key[1] or "", {}).get("label") or key[0]).lower()
                own = s["name"].lower()
                if lab in units and lab not in own and own.split(" (")[0] not in lab:
                    note["name refused: it belongs to another country"].append((s["name"], a, key[0]))
                    continue
                f, t = years_of(key[1])
                if (f is not None and a < f - 1) or (t is not None and a > t + 1):
                    note["name refused: out of its dates"].append((s["name"], a, key[0]))
                    continue
                if own.split(" (")[0] not in lab and sum(x["size"] for x in others if shapely.contains(w, x["dot"])) > 0.03 * size:
                    note["name refused: one label for several countries"].append((s["name"], a, key[0]))
                    continue
                pick, top = key, v
            dated = ohm_name(s, a)
            renamed = dated and dated[1] and len({o["name"] for o in s["dated"] if o["qid"] == dated[1]}) > 1   # one state, several names: only the dated one is right
            if dated and not (pick and ((pick[1] == dated[1] and not renamed) or (pick[1] != dated[1] and None not in years_of(pick[1])))):
                # Cliopatria's name is kept if both mean the same state, or if it is the name of a period with a start and an end
                if pick:
                    note["name taken from OpenHistoricalMap instead"].append((s["name"], a, pick[0], dated[0]))
                pick = dated
            rows.append([a, b - 1, pick])
        # a gap in the names is Cliopatria mislabelling the ground for a while; CShapes says it is the same state throughout
        known = [r[2] for r in rows if r[2]]
        for i, r in enumerate(rows):
            if r[2] is None and known:
                before = next((q[2] for q in rows[i::-1] if q[2]), None)
                after = next((q[2] for q in rows[i:] if q[2]), None)
                for c in (before, after):
                    f, t = years_of(c[1]) if c else (None, None)
                    if c and (f is None or f <= r[0]) and (t is None or t >= r[1]):
                        r[2] = c
                        break
        for a, b, key in rows:
            if out and out[-1]["base"] == s["id"] and out[-1]["key"] == key:
                out[-1]["t"] = b
                continue
            out.append(dict(s, id=f"{s['id']}.{a}", base=s["id"], key=key, f=a, t=b, name=key[0] if key else s["name"], wp=key[3] if key else None, qid=key[1] if key else None, whole=key[2] if key else None))
        note["CShapes names from Cliopatria" if known else "CShapes keeps its own name"] += 1
    # one country under two spellings of one name: keep the one used longer
    use = collections.Counter()
    for s in out:
        use[(str(s["code"]), s["name"])] += s["t"] - s["f"] + 1
    for s in out:
        for (code, other), n in use.items():
            if code == str(s["code"]) and n > use[(code, s["name"])] and spelled_alike(s["name"], other):
                k = next(x for x in out if x["name"] == other and str(x["code"]) == code)
                note["two spellings of one name"].append((s["name"], s["f"], other))
                s.update(name=other, wp=s["wp"] or k["wp"])
                break
    by_code = collections.defaultdict(list)
    for s in out:
        if s["status"] == "independent":
            by_code[str(s["code"])].append(s)
    for s in out:   # a dependency answers to its owner
        if s["status"] != "independent":
            o = next((x for x in by_code[str(s["owner"])] if x["f"] <= s["f"] <= x["t"]), None)
            if o:
                s["whole"] = o["whole"] or o["name"]
                if s["status"] == "occupied" and s["key"] is None and any(x["f"] > s["t"] for x in by_code[str(s["code"])]) and not any(x["t"] < s["f"] for x in by_code[str(s["code"])]):
                    # CShapes files an occupied zone under the state that was founded there later, and under one occupier only
                    note["occupied zone left to Cliopatria, which draws each occupier"].append((s["name"], s["f"], s["t"], o["name"]))
                    s["drop"] = True
                    G["held"].append(s)
    return [s for s in out if not s.get("drop")]


def last_years(cs, clio, note):
    """CShapes stops in 2019. Carry it on only if Cliopatria shows no state appearing or vanishing since."""
    then = {k["name"] for k in clio if k["f"] <= 2019 <= k["t"]}
    now = {k["name"] for k in clio if k["f"] <= LAST <= k["t"]}
    note["states that changed after 2019"] = sorted(then ^ now)
    for s in cs:
        if s["t"] == 2019:
            s["t"] = LAST


def main():
    src = pickle.load(open(WORK / "sources.pkl", "rb"))
    G["wd"] = json.loads((WORK / "wikidata.json").read_text())
    note = collections.defaultdict(list)
    for k in ("start moved to the recorded year", "end moved to the recorded year", "start agrees", "end agrees", "no single recorded year", "CShapes names from Cliopatria", "CShapes keeps its own name"):
        note[k] = 0
    note["OpenHistoricalMap shapes that could not be used"] = src["refused"]
    for k in src["clio"]:
        k["c"] = coarse(k["geom"])
    swap_back(src["clio"], note)
    before = [dict(k) for k in src["clio"]]
    clio = date_clio(src["clio"], src["ohm"], note)
    clio = rules2.before_it_existed(clio, years_of, coarse, note)
    clio = rules2.held_for_a_moment(clio, src["ohm"], coarse, note)
    fixed, over = rules2.kept_fixes(before, src["cshapes"], G["wd"], coarse, note)
    clio += fixed
    for k in clio:   # does Wikidata have it, and do the dates it gives, if any, allow these years?
        a, b = years_of(k["qid"])
        k["real"] = k["qid"] is not None and (a is None or a <= k["f"]) and (b is None or b >= k["f"])
    G["clio"] = clio
    G["tree"] = shapely.STRtree([k["c"] for k in clio])
    G["whole"] = {}
    G["named"] = collections.defaultdict(list)
    for k in clio:
        G["named"][k["name"]].append(k)
    G["refused"], G["held"] = [], []
    ohm = accept_ohm(src["ohm"], note)
    clio = rules2.colonies(clio, ohm, G["refused"], coarse, note)
    for k in clio:
        k.setdefault("real", False)
    last_years(src["cshapes"], clio, note)
    G["names"] = load_names()
    cs = name_cshapes(src["cshapes"], [k for k in clio if not re.search(r"^fix|c\d+$", k["id"])], note)
    rules2.same_colony(cs, years_of, note)
    cs = rules2.occupied(cs, [k for k in clio if not k.get("fix")], years_of, coarse, note)
    last_years(over, clio, {})
    cs += over
    clio += rules2.zones(G["held"], clio, G["wd"], years_of, coarse, note)
    for k in clio:
        k["km2"] = float(km2(k["c"]))
        del k["c"]
    for s in cs:
        s["km2"] = float(km2(s["geom"]))
    pickle.dump(dict(cshapes=cs, ohm=ohm, clio=clio, surveyed=src["surveyed"]), open(WORK / "chosen.pkl", "wb"))
    (WORK / "decisions.json").write_text(json.dumps(note, indent=1, ensure_ascii=False, default=str))
    for k, v in note.items():
        print(f"{len(v) if isinstance(v, list) else v:>6}  {k}", "" if not isinstance(v, list) else v[:4])


if __name__ == "__main__":
    main()
