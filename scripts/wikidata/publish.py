"""The only thing that decides which people and events a visitor can see.

Reads what find.mjs and read.mjs brought back. A record is shown when its source
gives it a date and a place. Everything refused is counted, with the reason.

public/data/people.json, events.json   the best known of all periods, loaded first
public/data/time/                      everything, by period and then by area
public/data/names/                     every name, for search
"""
import json, math, re, shutil, sys
from collections import Counter, defaultdict
import numpy as np
import rules
from atlas_map import ROOT, Atlas, plain

READ = ROOT / ".cache/wikidata/read"
FOUND = ROOT / ".cache/wikidata/found"
OUT = ROOT / "public/data"
LAST = rules.LAST
CUTS = [-3000, -500, 1, 500, 1000, 1300, 1500, 1600, 1700, 1800, 1850, 1900, 1925, 1950, 1975, 2000, LAST + 1]
WIKIS = 5            # a person who never ruled needs this many Wikipedias
TOO_BIG = 25_000     # km2; the middle of anything larger is not where something happened
FIRST_PEOPLE, FIRST_EVENTS = 6000, 1500
TOP, CELL = 2500, 2500   # records in a period's first file, and in one area file
UNITS = {"Q712226": 1, "Q35852": .01, "Q25343": 1e-6, "Q232291": 2.589988, "Q81292": .00404686}
# held no throne of their own, or not yet, or no longer
NOT_RULING = re.compile(r"\b(elect|designate|emerit\w*|pretender|claimant|vice|deputy|spouse|consort|dowager|regent|regency|governor|viceroy|lieutenant|first lady|first gentleman|titular|honorary|candidate|heir|crown prince|mayor)\b|vice-", re.I)
KINDS = [  # the first that fits names the kind; the order goes from exact to general
    ("Q465299", "culture"), ("Q15661340", "ancient city"), ("Q2974842", "ancient city"), ("P575", "discovery"), ("Q752783", "exploration"), ("Q2401485", "exploration"),
    ("Q131569", "treaty"), ("Q41397", "atrocity"), ("Q3199915", "atrocity"), ("Q3882219", "atrocity"), ("Q188055", "siege"), ("Q178561", "battle"),
    ("Q10931", "revolution"), ("Q124734", "revolution"), ("Q45382", "revolution"), ("Q198", "war"), ("Q831663", "war"), ("Q7944", "disaster"), ("Q7692360", "disaster"),
    ("Q168247", "disaster"), ("Q44512", "disaster"), ("Q8065", "disaster"), ("Q645883", "battle"), ("Q350604", "war"), ("Q3839081", "disaster"), ("Q13418847", "event")]

refused = Counter()
examples = defaultdict(list)
WANTED = {}          # what was said about each name on the test list


def no(why, r):
    refused[why] += 1
    if r.get("w") in WANTED:
        WANTED[r["w"]].append(why)
    ex = examples[why]
    if len(ex) < 12 or r.get("f", 0) > ex[-1][0]:
        ex.append((r.get("f", 0), r.get("n") or r["q"], r["q"]))
        ex.sort(reverse=True)
        del ex[12:]


def rows(path):
    if path.exists():
        with open(path) as f:
            for line in f:
                try:
                    yield json.loads(line)
                except ValueError:
                    pass


def score(n):
    return max(3, min(100, round(100 * math.log(n + 1) / math.log(350))))


def first(c, pid):
    sts = [s for s in c.get(pid, []) if s[0] not in ("?", "-", "off earth")]
    return next((s[0] for s in sts if s[1]), sts[0][0] if sts else None)


def point(c):
    p = first(c, "P625")
    ok = isinstance(p, list) and len(p) == 2 and abs(p[0]) <= 180 and abs(p[1]) <= 90 and tuple(p) != (0, 0)
    return [round(p[0], 3), round(p[1], 3)] if ok else None


class World:
    """The offices, states and places that people and events point at."""
    def __init__(self):
        self.of, moved = {}, {}
        for r in rows(READ / "linked.jsonl"):
            if "c" in r:
                self.of[r["q"]] = r
            elif r.get("to"):
                moved[r["q"]] = r["to"]
        for a, b in moved.items():
            if b in self.of:
                self.of[a] = self.of[b]

    def size(self, q):
        a = first(self.of.get(q, {}).get("c", {}), "P2046")
        return a[0] * UNITS[a[1]] if isinstance(a, list) and a[1] in UNITS else None

    def big(self, q):
        """Whether the middle of this place says nothing about where something happened."""
        c = self.of.get(q, {}).get("c", {})
        a = self.size(q)
        return a > TOO_BIG if a is not None else "P36" in c or "P1906" in c or "P1313" in c

    def place(self, q):
        r = self.of.get(q)
        at = r and point(r["c"])
        return dict(at=at, name=r.get("n")) if at else None


def base(r, portraits, hidden, i=0):
    out = dict(id=r["q"] + (f"#{i + 1}" if i else ""), name=r["n"], description=r.get("d"), wp=r.get("w"), prominence=score(r["f"]))
    if r["q"] not in hidden:
        out.update(portraits.get(r["q"], {}))
    return {k: v for k, v in out.items() if v is not None}


def reigns(r, w, offices, heads):
    """Every stretch in a ruling office, with the states it could mean."""
    c, out = r["c"], []
    dead = rules.date(c, "P570")
    terms = [(s[0], s[3] if len(s) > 3 else {}) for s in c.get("P39", [])]
    for office, q in terms:
        o = w.of.get(office)
        if office not in offices or not o or NOT_RULING.search(o.get("n") or ""):
            continue
        realms = [x for k in ("P1001", "P642", "P17") for x in q.get(k, [])] or [s[0] for k in ("P1001", "P17") for s in o["c"].get(k, [])]
        out.append(dict(office=o.get("n"), realms=[x for x in realms if re.match(r"^Q\d+$", str(x))], a=q.get("P580"), b=q.get("P582")))
    for h in heads:
        out.append(dict(office=h["what"], realms=[h["headOf"]], a=[h["from"]], b=[h["to"]] if h.get("to") else None, listed=True))
    good = []
    for t in out:
        a, b = rules.years(t["a"][0]) if t["a"] else None, rules.years(t["b"][0]) if t["b"] else None
        if not a or rules.gap(*a) > rules.WIDE:
            t["why"] = "no start of reign"
        elif t["b"] and not b:
            t["why"] = "end of reign recorded as not known"
        elif not b and (dead[0] != "none" or rules.gap(a[0], LAST) > 60):
            t["why"] = "no end of reign"
        elif b and (rules.gap(a[0], b[1]) < 0 or rules.gap(a[0], b[1]) > 75):
            t["why"] = "reign dates do not fit one life"
        else:
            t.update(startYear=a[0], endYear=b[1] if b else LAST, **({} if b else {"ongoing": True}), **rules.how_sure(a, b or a))
        good.append(t)
    return good


def seat(t, w, atlas):
    """The capital in the middle of the reign, if the map agrees whose it was. Else the reason."""
    why = "the office names no state"
    mid = t["startYear"] + rules.gap(t["startYear"], min(t["endYear"], LAST)) // 2
    mid = mid or 1
    for realm in dict.fromkeys(t["realms"]):
        s = w.of.get(realm)
        if not s:
            continue
        cap = rules.capital_in(s["c"], mid)
        p = cap and w.place(cap)
        if not p:
            if why == "the office names no state":
                why = "no single capital recorded for that year"
            continue
        held = atlas.holder(mid, p["at"])
        if not held:
            why = "the map has no state at the capital that year"
            continue
        ids, names = atlas.stands_for(held)
        kin = {realm} | {x[0] for k in ("P1365", "P1366", "P460") for x in s["c"].get(k, []) if first(w.of.get(x[0], {}).get("c", {}), "P36") == cap}
        if kin & ids or plain(s.get("n")) in names:
            return dict(at=p["at"], place=p["name"], realm=held[0] if realm in atlas.ids.get(held[0], []) else s["n"], realmQ=realm), None
        why = f"the map shows another state holding the capital"
        t["clash"] = (s["n"], p["name"], mid, held[0])
    return None, why


def one_seat(terms, atlas):
    """Somebody with several thrones at once is shown in the largest state, not in every capital."""
    terms.sort(key=lambda t: (-t["area"], t["startYear"]))
    keep = []
    for t in terms:
        if any(t["startYear"] < k["endYear"] and k["startYear"] < t["endYear"] or (t["startYear"], t["endYear"]) == (k["startYear"], k["endYear"]) for k in keep):
            continue
        keep.append(t)
    return sorted(keep, key=lambda t: t["startYear"]), len(terms) - len(keep)


def where(r, w):
    """(place, None), (None, reason), or ('wide', None) for something too widespread to pin."""
    c = r["c"]
    named = [s[0] for k in ("P276", "P189", "P1427") for s in c.get(k, []) if re.match(r"^Q\d+$", str(s[0]))]
    small = [q for q in named if not w.big(q) and w.place(q)]
    large = [q for q in named if w.big(q)]
    own = point(c)
    if own and not (large and not small):
        return dict(at=own, place=w.of.get(small[0], {}).get("n") if len(small) == 1 else None), None
    if len(small) == 1:
        p = w.place(small[0])
        return dict(at=p["at"], place=p["name"]), None
    if large or len(small) > 1:
        return "wide", None
    return None, "no place recorded"


def main():
    w, atlas = World(), Atlas()
    must = json.loads((ROOT / "facts/must-have.json").read_text())
    WANTED.update({t: [] for t in must["people"] + must["events"]})
    portraits = json.loads((ROOT / "facts/portraits.json").read_text())
    hidden = {r["q"] for r in rows(READ / "family.jsonl")}
    offices, heads = set(), defaultdict(list)
    for r in rows(FOUND / "rulers.jsonl"):
        if "offices" in r:
            offices |= set(r["offices"])
        elif r.get("headOf"):
            y = lambda t: t and [rules_iso(t), 9]
            heads[r["q"]].append(dict(r, **{"from": y(r["from"]), "to": y(r.get("to"))}))
    offices |= {s[0] for r in w.of.values() for s in r["c"].get("P1906", [])}
    roots = defaultdict(set)
    for r in rows(FOUND / "events.jsonl"):
        if "q" in r:
            roots[r["q"]] |= set(r["roots"])
    extent = json.loads((OUT / "extent.json").read_text())["parts"]

    def area(name, y):
        return next((x[2] for x in extent.get(name, []) if x[0] <= y <= x[1]), 0)

    people, events, clashes, seen = [], [], [], set()
    for f in sorted(READ.glob("[0-9]*.jsonl")):
        for r in rows(f):
            if "c" not in r or r["q"] in seen:
                if "few" in r:
                    refused["fewer than 5 Wikipedias, and never ruled"] += 1
                continue
            seen.add(r["q"])
            if r.get("w") in WANTED:
                WANTED[r["w"]].append("found")
            c = r["c"]
            if not r.get("n"):
                no("no English name", r)
                continue
            if any(s[0] == "Q5" for s in c.get("P31", [])):
                shown = []
                for t in reigns(r, w, offices, heads.get(r["q"], [])):
                    if "why" in t:
                        no(t["why"], r)
                        continue
                    if t["startYear"] > LAST:
                        continue
                    s, why = seat(t, w, atlas)
                    if not s:
                        no(why, r)
                        if "clash" in t:
                            clashes.append((r["f"], r["n"], *t["clash"]))
                        continue
                    t.update(s, area=area(s["realm"], max(t["startYear"], -3000)))
                    shown.append(t)
                shown, extra = one_seat(shown, atlas)
                refused["another throne held at the same time, shown at the largest"] += extra
                for i, t in enumerate(shown):
                    people.append(dict(base(r, portraits, hidden, i), kind="ruler", category=t["realm"], office=t["office"], startYear=t["startYear"], endYear=min(t["endYear"], LAST),
                                       **{k: True for k in ("ongoing", "approx", "vague") if t.get(k)}, lng=t["at"][0], lat=t["at"][1], place=t["place"], placeRole="seat"))
                if shown:
                    continue
                if r["f"] < WIKIS:
                    no("fewer than 5 Wikipedias, and no reign that can be shown", r)
                    continue
                life, why = rules.life(c)
                if not life:
                    no(why, r)
                    continue
                born = [s[0] for s in c.get("P19", []) if not w.big(s[0]) and w.place(s[0])]
                pref = [s[0] for s in c.get("P19", []) if s[1] and s[0] in born]
                born = pref or born
                if len(set(born)) != 1:
                    no("sources give several birthplaces" if born else "no birthplace smaller than a country or province" if c.get("P19") else "no birthplace", r)
                    continue
                p = w.place(born[0])
                people.append(dict(base(r, portraits, hidden), kind="figure", **life, lng=p["at"][0], lat=p["at"][1], place=p["name"], placeRole="born"))
            elif r["q"] in roots:
                t, why = rules.when(c)
                if not t:
                    no(why, r)
                    continue
                if t["startYear"] > LAST or t["endYear"] < -3000:
                    no("outside the years of the map", r)
                    continue
                p, why = where(r, w)
                if not p:
                    no(why, r)
                    continue
                kind = next(k for q, k in KINDS if q in roots[r["q"]])
                e = dict(base(r, {}, hidden), kind="event", category=kind, **t)
                e["endYear"] = min(e["endYear"], LAST)
                e.update({"wide": True} if p == "wide" else {k: v for k, v in dict(lng=p["at"][0], lat=p["at"][1], place=p["place"]).items() if v is not None})
                events.append(e)
    write(people, events)
    clashes.sort(reverse=True)
    have = {e.get("wp") for e in people + events}
    wanted = {t: "; ".join(dict.fromkeys(x for x in v if x != "found")) or ("found, but nothing said why it is not shown" if v else "the search did not find it") for t, v in WANTED.items() if t not in have}
    ids = Counter(p["kind"] for p in {p["id"].split("#")[0]: p for p in people}.values())
    scope = dict(found=len(seen) + refused["fewer than 5 Wikipedias, and never ruled"], people_shown=sum(ids.values()), ruler_people=ids["ruler"], wanted=wanted, ohm_shapes=ohm_count())
    report = dict(**scope, people=len(people), rulers=sum(p["kind"] == "ruler" for p in people), events=len(events), pinned=sum("wide" not in e for e in events),
                  kinds=Counter(e["category"] for e in events), refused=dict(refused.most_common()), examples={k: [x[1:] for x in v] for k, v in examples.items()}, clashes=clashes[:400], clash_count=len(clashes))
    (ROOT / "facts/people-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k not in ("examples", "clashes")}, ensure_ascii=False, indent=1))


def ohm_count():
    p = ROOT / ".cache/work/sources.pkl"
    if not p.exists():
        return 0
    import pickle
    s = pickle.loads(p.read_bytes())
    return len(s["ohm"]) + len(s["refused"])


def rules_iso(t):
    """The query service counts 1 BCE as year 0; records count it as -1."""
    y = int(re.match(r"^-?\d+", t)[0])
    y = y if y > 0 else y - 1
    return f"{'+' if y > 0 else '-'}{abs(y):04d}-00-00"


def write(people, events):
    for d in ("time", "names"):
        shutil.rmtree(OUT / d, ignore_errors=True)
        (OUT / d).mkdir(parents=True)
    dump = lambda p, x: p.write_text(json.dumps(x, ensure_ascii=False, separators=(",", ":")))
    rank = lambda e: (-e["prominence"], e["id"])
    dump(OUT / "people.json", sorted((p for p in people if p.get("wp")), key=rank)[:FIRST_PEOPLE])
    dump(OUT / "events.json", sorted((e for e in events if "wide" not in e), key=rank)[:FIRST_EVENTS])
    index, names = [], defaultdict(list)
    for n, (a, z) in enumerate(zip(CUTS, CUTS[1:])):
        live = sorted((e for e in people + events if e["startYear"] < z and e["endYear"] >= a), key=rank)
        wide = [e for e in live if "wide" in e]
        pins = [e for e in live if "wide" not in e]
        dump(OUT / f"time/{n}.json", pins[:TOP] + wide)
        for e in pins[:TOP] + wide:
            names[e["id"]].append((n, 0))
        cells = []

        def split(rs, x0, y0, x1, y1):
            if not rs:
                return
            if len(rs) > CELL and x1 - x0 > .5:
                mx, my = (x0 + x1) / 2, (y0 + y1) / 2
                for bx in ((x0, y0, mx, my), (mx, y0, x1, my), (x0, my, mx, y1), (mx, my, x1, y1)):
                    split([e for e in rs if bx[0] <= e["lng"] < bx[2] and bx[1] <= e["lat"] < bx[3]], *bx)
                return
            k = len(cells) + 1
            cells.append([round(v, 3) for v in (x0, y0, x1, y1)])
            dump(OUT / f"time/{n}-{k}.json", rs)
            for e in rs:
                names[e["id"]].append((n, k))
        split(pins[TOP:], -180, -90, 180.001, 90.001)
        index.append(dict(**{"from": a, "to": z - 1}, cells=cells))
    dump(OUT / "time/index.json", index)
    # how much there is, by place and by year
    grid = Counter((math.floor(e["lng"] / 5) * 5 + 2.5, math.floor(e["lat"] / 5) * 5 + 2.5) for e in people + events if "wide" not in e)
    ordinal = lambda y: (y - 1 if y > 0 else y) + 3000
    steps = np.zeros(ordinal(LAST) + 2, dtype=int)
    for p in people:
        steps[max(ordinal(p["startYear"]), 0)] += 1
        steps[max(ordinal(p["endYear"]), -1) + 1] -= 1
    dump(OUT / "time/cover.json", dict(total=len(people) + len(events), since1800=sum(e["startYear"] >= 1800 for e in people + events), first=-3000,
                                       grid=[[x, y, n] for (x, y), n in sorted(grid.items())], people=np.cumsum(steps)[:-1].tolist()))
    # search: a file for every two letters a word can start with
    shards = defaultdict(dict)
    for e in people + events:
        row = [e["name"], "rfe"[("ruler", "figure", "event").index(e["kind"])], e["startYear"], e["endYear"], e["prominence"], e["id"], *names[e["id"]][0]] if names[e["id"]] else None
        for word in set(plain(e["name"]).split()) if row else ():
            if len(word) >= 2:
                shards[word[:2]][e["id"]] = row
    for k, v in shards.items():
        dump(OUT / f"names/{k}.json", sorted(v.values(), key=lambda x: -x[4]))


if __name__ == "__main__":
    main()
