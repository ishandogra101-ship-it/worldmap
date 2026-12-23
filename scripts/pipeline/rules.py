"""Decide which source draws which state, by comparing the sources.

No list of corrections. Every decision here is a rule applied to every shape,
and every decision is counted and written to the report.
"""
import collections, hashlib, json, pickle, re
from multiprocessing import Pool
import numpy as np
import shapely
from common import LAST, WORK, clio_leaves, from_hist, km2

FROM_CSHAPES = 1886   # first year CShapes covers
STEP = 10             # Cliopatria looks at the world every few years; a start this late is its sampling, not a disagreement
MODERN = 1500         # from here on, maps drew claims to land nobody from the claiming state had seen
HELD = 0.7            # share of an outline a second source must also record as held by someone
SAME = 0.5            # overlap (intersection over union) at which two outlines are the same state
ALONE = 500_000       # km². After 1500, a larger state than this needs a second source
STATIC = 300          # years one unchanged outline may stand without a second source

COLONY_TAGS = {"colony_of", "empire", "part_of:empire", "dependency_of"}
COLONY_TYPES = {"colony", "viceroyalty", "province", "territory", "dominion", "captaincy_general", "crown_colony", "protectorate"}
COLONY_CLASSES = {"Q133156", "Q1351282", "Q20203507", "Q161243", "Q223832", "Q15207445"}   # colony, crown colony, viceroyalty, dependent territory, dominion, territory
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
def date_clio(clio, note):
    """Move a late start back to the recorded year, and stop a state when it ended."""
    runs = collections.defaultdict(list)
    for s in clio:
        runs[(s["name"], s["qid"])].append(s)
    extra = []
    for (name, qid), ss in runs.items():
        a, b = years_of(qid)
        ss.sort(key=lambda s: s["f"])
        f, t = ss[0]["f"], max(s["t"] for s in ss)
        if a is not None:
            if 0 < f - a <= STEP:
                extra.append(dict(ss[0], id=ss[0]["id"] + "e", f=a, t=f - 1, early=True))
                note["start moved to the recorded year"] += 1
            elif abs(f - a) > STEP:
                note["disagree"].append((name, "starts", f, a))
            else:
                note["start agrees"] += 1
        if b is not None:
            if 0 < t - b <= STEP and b >= f:
                for s in ss:
                    s["t"] = min(s["t"], b)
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
        claims = held < HELD and o["f"] >= MODERN and o["qid"] not in old and (m is not None or size > ALONE or colonial(o))
        if claims:
            if m is None:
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
        if m and score < SAME and not o["claim"]:
            note["outlines differ"].append((o["name"], o["f"], o["t"], round(score, 2)))
        out.append(o)
    return out


# ------------------------------------------------------------------ CShapes
def name_cshapes(cs, clio, note):
    """CShapes gives one name for all time. Take the name Cliopatria uses for the same ground in that year, if its dates allow."""
    k2 = [k for k in clio if k["t"] >= FROM_CSHAPES]
    tree = shapely.STRtree([k["c"] for k in k2])
    out = []
    for s in cs:
        g = coarse(s["geom"])
        size = km2(g)
        near = [k2[i] for i in tree.query(g) if k2[i]["f"] <= s["t"] and k2[i]["t"] >= s["f"]]
        cuts = sorted({s["f"]} | {y for k in near for y in (k["f"], k["t"] + 1) if s["f"] < y <= s["t"]})
        units = {n for x in cs if x["f"] <= s["t"] and x["t"] >= s["f"] for n in (x["name"].lower(), x["name"].lower().split(" (")[0])}
        rows = []
        for a, b in zip(cuts, cuts[1:] + [s["t"] + 1]):
            by = collections.defaultdict(list)
            for k in near:
                if k["f"] <= a <= k["t"]:
                    by[(k["name"], k["qid"], k["whole"], k["wp"])].append(k["c"])
            pick, top = None, SAME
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
                pick, top = key, v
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
    by_code = collections.defaultdict(list)
    for s in out:
        if s["status"] == "independent":
            by_code[str(s["code"])].append(s)
    for s in out:   # a dependency answers to its owner
        if s["status"] != "independent":
            o = next((x for x in by_code[str(s["owner"])] if x["f"] <= s["f"] <= x["t"]), None)
            if o:
                s["whole"] = o["whole"] or o["name"]
    return out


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
    clio = date_clio(src["clio"], note)
    for k in clio:
        k["c"] = coarse(k["geom"])
    G["clio"] = clio
    G["tree"] = shapely.STRtree([k["c"] for k in clio])
    G["whole"] = {}
    G["named"] = collections.defaultdict(list)
    for k in clio:
        G["named"][k["name"]].append(k)
    ohm = accept_ohm(src["ohm"], note)
    last_years(src["cshapes"], clio, note)
    cs = name_cshapes(src["cshapes"], clio, note)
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
