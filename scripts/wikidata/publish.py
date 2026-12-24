"""The only thing that decides which people and events a visitor can see.

Reads what find.mjs and read.mjs brought back. A record is shown when its source
gives it a date and a place. Everything refused is counted, with the reason.

public/data/people.json, events.json   the best known of all periods, loaded first
public/data/time/                      everything, by period and then by area
public/data/names/                     every name, for search
public/data/reigns/                    everybody in power, with the state they ruled as the map names it
"""
import html, json, math, re, shutil, sys
from collections import Counter, defaultdict
import numpy as np
import rules
from atlas_map import ROOT, Atlas, plain

READ = ROOT / ".cache/wikidata/read"
FOUND = ROOT / ".cache/wikidata/found"
OUT = ROOT / "public/data"
LAST = rules.LAST
CUTS = [-3000, -500, 1, 500, 1000, 1300, 1500, 1600, 1700, 1800, 1850, 1900, 1950, 2000, LAST + 1]
PERSON = {"Q5", "Q21070568"}     # a human, and a human whose existence is disputed
WIKIS = 5            # a person who never ruled needs this many Wikipedias
TOO_BIG = 25_000     # km2; the middle of anything larger is not where something happened
FIRST_PEOPLE, FIRST_EVENTS = 6000, 1500
TOP, CELL = 2500, 2500   # records in a period's first file, and in one area file
UNITS = {"Q712226": 1, "Q35852": .01, "Q25343": 1e-6, "Q232291": 2.589988, "Q81292": .00404686}
# held no throne of their own, or not yet, or no longer
NOT_RULING = re.compile(r"\b(elect|designate|emerit\w*|pretender|claimant|vice|deputy|spouse|consort|dowager|regent|regency|governor|viceroy|lieutenant|first lady|first gentleman|titular|honorary|candidate|heir|crown prince|mayor|bank)\b|vice-", re.I)
KINDS = [  # the first that fits names the kind; the order goes from exact to general
    ("Q465299", "culture"), ("Q15661340", "ancient city"), ("Q2974842", "lost city"), ("P575", "discovery"), ("Q752783", "exploration"), ("Q2401485", "exploration"),
    ("Q518554", "event"), ("Q131569", "treaty"), ("Q41397", "atrocity"), ("Q3199915", "atrocity"), ("Q3882219", "atrocity"), ("Q188055", "siege"), ("Q178561", "battle"),
    ("Q10931", "revolution"), ("Q124734", "revolution"), ("Q45382", "revolution"), ("Q198", "war"), ("Q831663", "war"), ("Q7944", "disaster"), ("Q7692360", "disaster"),
    ("Q168247", "disaster"), ("Q44512", "disaster"), ("Q8065", "disaster"), ("Q645883", "military operation"), ("Q350604", "war"), ("Q3839081", "disaster or attack"), ("Q13418847", "event"), ("Q18603729", "event"), ("Q273120", "event"), ("Q381072", "event"), ("Q900406", "event")]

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


KNOWN = 10          # Wikipedias; an event with no spot of its own is listed only from here up
REGION = {"Q82794", "Q3502482", "Q1620908", "Q5107", "Q165"}   # geographic, cultural or historical region, continent, sea
NATURE = {"Q34763", "Q46831", "Q4022", "Q33837", "Q12284", "Q160091"}   # peninsula, mountain range, river, archipelago, canal, plain
WATER = {"Q37901", "Q204894", "Q39594", "Q165"}     # strait, marginal sea, bay, sea: the spot of a battle, but not of a war
TOWN = {"Q515", "Q486972", "Q3957", "Q532", "Q1549591", "Q15661340", "Q839954", "Q148837", "Q133442"}   # city, settlement, town, village, big city, ancient city, dig site, Greek city, city-state
OF_THEM = re.compile(r"^[A-Z][\w-]+(?: and \w+)* of ")   # "Murder of ...": an article on what happened to somebody


def called(r, person=False):
    """The Wikipedia title where there is one: far more people watch it, so it is spelled better and seldom vandalised."""
    title, own = re.sub(r" \([^)]*\)$", "", r.get("w") or ""), r.get("n")
    if own and person and own[0].islower():     # "disappearance of ..." filed as the person
        own = OF_THEM.sub("", own[0].upper() + own[1:])
    if not title or own and person and OF_THEM.match(title) and set(plain(own).split()) <= set(plain(title).split()):
        return own
    return title


class World:
    """The offices, states and places that people and events point at."""
    def __init__(self):
        self.of, moved = {}, {}
        for r in rows(READ / "linked.jsonl"):
            if "c" in r:
                # an office or a place keeps its own name, unless Wikipedia's shares no word with it
                if r.get("w") and "P36" not in r["c"] and not set(plain(r.get("n")).split()) & set(plain(called(r)).split()):
                    r["n"] = called(r)
                self.of[r["q"]] = r
            elif r.get("to"):
                moved[r["q"]] = r["to"]
        for a, b in moved.items():
            if b in self.of:
                self.of[a] = self.of[b]
        self.heads = {q: {s[0] for k in ("P1906", "P1313") for s in r["c"].get(k, [])} for q, r in self.of.items()}
        self.first = {q: {s[0] for s in r["c"].get("P1906", [])} for q, r in self.of.items()}
        self.kinds = json.loads((ROOT / "facts/office-kinds.json").read_text())
        self.parts = defaultdict(list)
        for q, r in self.of.items():
            for x in {s[0] for k in ("P17", "P361") for s in r["c"].get(k, [])} - {q}:
                if "P36" in r["c"]:
                    self.parts[x].append(q)

    def sort(self, office):
        """What sort of office it is, two steps up."""
        up = {office} | set(self.kinds.get(office, []))
        return up | {y for x in up for y in self.kinds.get(x, [])}

    def crown(self, office):
        return bool(self.sort(office) & {"Q116", "Q2304859"})

    def headed(self, office, state, year):
        """Whether an office can be the head of a state, by the offices the state's own record
        lists for that time. A castle governor is not, and nor is an emir in a republic."""
        def then(offices):
            return {x for x in offices if (founded(self.of.get(x, {}).get("c", {})) or year) <= year}
        listed = then(self.heads.get(state, ()))
        if not listed or self.sort(office) & listed:
            return True
        elected = {"Q48352", "Q2285706"}
        if self.crown(office):
            tops = then(self.first.get(state, ()))
            return not tops or any(self.crown(x) or not self.sort(x) & elected for x in tops)
        return bool(self.sort(office) & elected) or office == "Q1097498"

    def size(self, q):
        a = first(self.of.get(q, {}).get("c", {}), "P2046")
        return a[0] * UNITS[a[1]] if isinstance(a, list) and a[1] in UNITS else None

    def country(self, q):
        return any(s[0] in ("Q3624078", "Q6256", "Q3024240") for s in self.of.get(q, {}).get("c", {}).get("P31", []))

    def water(self, q):
        return any(s[0] in WATER for s in self.of.get(q, {}).get("c", {}).get("P31", []))

    def big(self, q):
        """Whether the middle of this place says nothing about where something happened."""
        c = self.of.get(q, {}).get("c", {})
        a = self.size(q)
        kinds = {s[0] for s in c.get("P31", [])}
        if a is None and not kinds & TOWN and (kinds & REGION or self.country(q) or kinds & NATURE and "P131" not in c):
            return True     # a natural feature filed under no one district crosses many
        return a > TOO_BIG or a > 1000 and "P1906" in c if a is not None else "P36" in c or "P1906" in c or "P1313" in c

    def inside(self, q, big):
        """Whether one place lies in another, by up to three steps of what its record says it is part of."""
        if q in links(self.of.get(big, {}).get("c", {}), "P36"):
            return True
        seen, step = set(), {q}
        for _ in range(3):
            step = {x for y in step for x in links(self.of.get(y, {}).get("c", {}), "P131", "P17", "P361", "P706")} - seen
            seen |= step
        return big in seen

    def place(self, q):
        r = self.of.get(q)
        at = r and point(r["c"])
        if r and not at:     # a house or a quarter with no position of its own: the town it is in
            up = {s[0] for k in ("P276", "P131") for s in r["c"].get(k, [])}
            r = self.of.get(up.pop()) if len(up) == 1 else None
            at = r and not self.big(r["q"]) and point(r["c"])
        return dict(at=at, name=r.get("n")) if at else None


def base(r, portraits, hidden, i=0):
    out = dict(id=r["q"] + (f"#{i + 1}" if i else ""), name=r["n"], description=r.get("d"), wp=r.get("w"), prominence=score(r["f"]))
    if r["q"] not in hidden:
        out.update(portraits.get(r["q"], {}))
    return {k: v for k, v in out.items() if v is not None}


CLUB = re.compile(r"presiden|chair|minister|leader|head|secretary|premier|chancellor", re.I)   # bare titles that companies and clubs use too
SOVEREIGN = {"Q116", "Q1097498", "Q48352", "Q2285706"}   # monarch, ruler, head of state, head of government


def domain(office, o, q, w):
    """The states an office ruled. The country it merely sits in is not enough: a chief
    minister of Madhya Pradesh did not rule from New Delhi."""
    named = [x for k in ("P1001", "P642") for x in q.get(k, [])] or [s[0] for s in o["c"].get("P1001", [])]
    if named:
        return named
    if len((o.get("n") or "").split()) == 1 and CLUB.search(o["n"]) or office in SOVEREIGN:
        return []           # "president" or "head of government", with only the country it was in
    country = q.get("P17", []) or [s[0] for s in o["c"].get("P17", [])]
    kind = {s[0] for s in o["c"].get("P279", [])}
    return [x for x in country if kind & SOVEREIGN or office in w.heads.get(x, ())]


def reigns(r, w, offices, heads):
    """Every stretch in a ruling office, with the states it could mean."""
    c, out = r["c"], []
    dead = rules.date(c, "P570")
    terms = [(s[0], s[3] if len(s) > 3 else {}) for s in c.get("P39", [])]
    for office, q in terms:
        o = w.of.get(office)
        if office not in offices or not o or NOT_RULING.search(o.get("n") or ""):
            continue
        realms = domain(office, o, q, w)
        out.append(dict(officeQ=office, office=re.sub(r"^list of .*", "ruler", o.get("n") or "ruler"), generic=len((o.get("n") or "").split()) == 1 and not CLUB.search(o.get("n") or ""), fame=o.get("f", 0) if "P1001" in o["c"] or "P17" in o["c"] else 0, realms=[x for x in realms if re.match(r"^Q\d+$", str(x))], a=q.get("P580"), b=q.get("P582")))
    for h in heads:
        out.append(dict(office=h["what"], fame=0, realms=[h["headOf"]], a=[h["from"]], b=[h["to"]] if h.get("to") else None, listed=True))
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
            t.update(startYear=a[0], endYear=b[1] if b else LAST, **({} if b else {"ongoing": True}), **rules.how_sure(a, b or a), **rules.certain(a, b or (LAST, LAST)))
        good.append(t)
    return good


def links(c, *ps):
    return {s[0] for k in ps for s in c.get(k, [])}


def near(p, q, km=30):
    dx = (p[0] - q[0]) * math.cos(math.radians((p[1] + q[1]) / 2))
    return math.hypot(dx, p[1] - q[1]) * 111.2 <= km


COMMON = {"kingdom", "empire", "republic", "state", "states", "dynasty", "duchy", "county", "sultanate", "caliphate", "federal", "government", "military",
          "democratic", "people", "north", "south", "east", "west", "northern", "southern", "eastern", "western", "great", "first", "second", "third", "fourth", "fifth", "union", "united", "socialist"}


def alike(a, b):
    """Sweden and the Swedish Empire: a telling word of each starts the same way."""
    a, b = ([x for x in plain(n).split() if len(x) >= 4 and x not in COMMON] for n in (a, b))
    return any(x[:max(4, min(len(x), len(y)) - 3)] == y[:max(4, min(len(x), len(y)) - 3)] for x in a for y in b)


def telling(n):
    """What a name says beyond the form of government: Nigeria, for the Federal Military Government of Nigeria."""
    return {x for x in plain(n).split() if x not in COMMON and x not in ("of", "the", "and", "islamic")}


def founded(c):
    a = [y for y in (rules.years(s[0]) for s in c.get("P571", [])) if y]
    return min(y[0] for y in a) if a else None


def same_state(realm, s, at, year, held, w, atlas):
    """Whether the state the map draws at a capital is the one the office belongs to.

    Either it is the same record or the same name. Or the drawn state's record names this one
    as its country or its whole, or one names the other as what came before or after it, both
    existed that year, and both had this capital that year: that is how France and the French
    Fifth Republic agree. A region is not taken for the country it lies in. Where no such
    link is recorded, alike names will do if this state is the older of the two.
    """
    ids, names = atlas.stands_for(held)
    if realm in ids or plain(s.get("n")) in names:
        return True
    if not rules.existed(s["c"], year):
        return False
    if not ids and telling(s.get("n")) and any(telling(n) == telling(s.get("n")) for n in held):
        return True     # drawn under a longer name that has no record of its own
    for h in ids:
        c = w.of.get(h, {}).get("c")
        old, new = founded(s["c"]), founded(c or {})
        phase = c and realm in links(c, "P17", "P361")
        by_name = old is not None and (new is None or old <= new) and any(alike(s.get("n"), n) for n in held)
        if c and (by_name or h in links(s["c"], "P1365", "P1366", "P460") or realm in links(c, "P17", "P361", "P1365", "P1366", "P460")) and rules.existed(c, year):
            seats = [w.place(x) for x in rules.capitals_in(c, year)]
            if any(p and near(p["at"], at) for p in seats) or phase and "P36" not in c:
                return True
    return False


def seat(t, w, atlas, citizen):
    """The capital in the middle of the reign, if the map agrees whose it was. Else the reason."""
    why = "the office names no state"
    mid = t["startYear"] + rules.gap(t["startYear"], min(t["endYear"], LAST)) // 2
    mid = mid or 1
    realms = [x for x in dict.fromkeys(t["realms"]) if x in w.of]
    # a civilisation with no capital of its own, such as Ancient Egypt, stands for its states of that year
    for x in list(realms):
        if "P36" not in w.of[x]["c"] and w.parts.get(x):
            realms += [h for h in w.parts.get(x, []) if rules.existed(w.of[h]["c"], mid) and ("P571" in w.of[h]["c"] or any(rules.dated_capital(w.of[h]["c"], q) for q in rules.capitals_in(w.of[h]["c"], mid)))]
            if t.get("only"):
                realms += [h for h in citizen if h in w.of]
    # a bare title such as "monarch" names no state: the ruler's own country
    # and "Mauryan Emperor" names the Maurya empire without linking to it
    if not any(rules.existed(w.of[x]["c"], mid) for x in realms) if t.get("generic") else not realms:
        realms = [x for x in citizen if x in w.of and rules.existed(w.of[x]["c"], mid) and (t.get("generic") or alike(t["office"], w.of[x].get("n")))]
    for realm in dict.fromkeys(realms):
        s = w.of[realm]
        caps = [(w.of[q].get("f", 0), w.place(q)) for q in rules.capitals_in(s["c"], mid) if w.place(q)
                and (rules.dated_capital(s["c"], q) or rules.existed(dict(P571=w.of[q]["c"].get("P571", [])), mid))]
        if not caps:
            if why == "the office names no state":
                why = "no capital recorded for that year"
            continue
        good = []
        for f, p in caps:
            held = atlas.holder(mid, p["at"])
            if not held:
                why = "the map has no state at the capital that year"
            elif same_state(realm, s, p["at"], mid, held, w, atlas):
                if t.get("officeQ") and not w.headed(t["officeQ"], realm, mid):
                    why = "an office below the head of the state"
                    t["below"] = (t["office"], s.get("n") or realm)
                    continue
                good.append((f, p, held))
            else:
                why = "the map shows another state holding the capital"
                t["clash"] = (s.get("n") or realm, p["name"], mid, held[0])
        if good:
            f, p, held = max(good, key=lambda g: (g[0], g[1]["name"] or ""))
            t.pop("clash", None)
            return dict(at=p["at"], place=p["name"], realm=held[0] if realm in atlas.ids.get(held[0], []) else s.get("n") or held[0], drawn=held[0], realmQ=realm, exact=realm in atlas.stands_for(held)[0] and not t.get("generic"), **({"oneOf": True} if len(caps) > 1 else {})), None
    return None, why


def on_map(t, w, atlas):
    """What the map calls the state this office belongs to, in each year of the reign. The same
    check as in seat(): the drawn state must be the office's own, by record or by name."""
    s, out, before = w.of[t["realmQ"]], [], None
    for y in range(max(t["startYear"], -3000), min(t["endYear"], LAST) + 1):
        held = atlas.holder(y, t["at"]) if y else before
        if held and held != before and held[0] not in out and same_state(t["realmQ"], s, t["at"], y, held, w, atlas):
            out.append(held[0])
        before = held
    return out


def stays_of(q, stays, spots, life):
    """[first year, last year, place, "lived" or "worked", and its position unless it is a whole region]."""
    out = []
    for place, a, b, how in stays.get(q, ()):
        p = spots.get(place, {})
        if not p.get("n") or rules.gap(life["startYear"], a) < 0 or rules.gap(b, life["endYear"]) < 0:
            continue        # outside the life the same record gives: one of the two is wrong
        small = p.get("at") and not p.get("seat") and p.get("km2", 0) <= TOO_BIG
        out.append([a, b, p["n"], how, *(p["at"] if small else ())])
    return sorted(out, key=lambda s: (s[0], s[1], s[2]))


def trim(people):
    """A description of one word counts only if others are described by it too. "Buddhism" is
    not what a person is, and "(1738-1789)" says nothing the dates do not."""
    one = lambda p: len((p.get("description") or "x x").split()) == 1
    often = Counter(p["description"].lower() for p in people if one(p))
    for p in people:
        if one(p) and (often[p["description"].lower()] < 3 or not re.search(r"[^\W\d]{3}", p["description"])):
            del p["description"]


def one_seat(terms, barred):
    """Somebody with several thrones at once is shown once: in their own country, or else at the best known."""
    terms.sort(key=lambda t: (not t["own"], -t["fame"], -t["area"], t["startYear"]))
    keep = []
    for t in terms:
        if any(t["startYear"] < k["endYear"] and k["startYear"] < t["endYear"] or (t["startYear"], t["endYear"]) == (k["startYear"], k["endYear"]) for k in keep):
            continue
        # their own throne could not be shown, so a lesser one abroad would mislead
        if not t["own"] and any(t["startYear"] < k["endYear"] and k["startYear"] < t["endYear"] for k in barred):
            continue
        keep.append(t)
    return sorted(keep, key=lambda t: t["startYear"]), len(terms) - len(keep)


def where(r, w, kind):
    """(place, None), (None, reason), or something that cannot be pinned: ('wide', None) when it was too widespread,
    ('country', None) when the record names no more than the country."""
    c = r["c"]
    # an object is pinned where it was found, not in the museum that has it now
    found = kind == "discovery" and "P189" in c
    named = [s[0] for k in (("P189",) if found else ("P276", "P189", "P1427")) for s in c.get(k, []) if re.match(r"^Q\d+$", str(s[0]))]
    vast = lambda q: w.big(q) or kind in ("war", "revolution") and (w.country(q) or w.water(q))
    small = [q for q in named if not vast(q) and w.place(q)]
    large = [q for q in named if vast(q)]
    own = point(c)
    if found and own and "P276" in c:
        own = None
    # the middle of a war between several countries, or one of many places when the rest are not known here
    if kind == "war" and own and not named and len({s[0] for s in c.get("P17", [])}) > 1 or not own and len(small) == 1 and any(q not in w.of for q in named):
        return "wide", None
    # one town among several lands does not stand for them all, unless it lies in them: the Holocaust is not Shanghai
    if len(small) == 1 and not own and kind not in ("battle", "siege") and not all(w.inside(small[0], q) for q in large):
        return "wide", None
    if own and not (large and not small):
        return dict(at=own, place=w.of.get(small[0], {}).get("n") if len(small) == 1 else None), None
    if len(small) == 1:
        p = w.place(small[0])
        return dict(at=p["at"], place=p["name"]), None
    if large or len(small) > 1:
        return "wide", None
    if "P17" in c:
        # a revolution or a war can be a whole country's; a battle or a flood has a spot, and the record does not say
        # which. The well-known ones are listed without a pin, and the panel says why.
        if kind in ("war", "revolution", "event"):
            return "wide", None
        return ("country", None) if r["f"] >= KNOWN else (None, f"only the country is recorded, and fewer than {KNOWN} Wikipedias")
    return None, "no place recorded"


def home(r, w):
    """Where to show somebody who never ruled: the birthplace, or else the place of death."""
    why = None
    for pid, role, what in (("P19", "born", "birthplace"), ("P20", "died", "place of death")):
        sts = r["c"].get(pid, [])
        got = [(s[0], s[1]) for s in sts if re.match(r"^Q\d+$", str(s[0])) and not w.big(s[0]) and w.place(s[0])]
        got = [q for q, best in got if best] or [q for q, _ in got]
        spots = [w.place(q) for q in dict.fromkeys(got)]
        if spots and all(near(p["at"], spots[0]["at"]) for p in spots):
            names = list(dict.fromkeys(p["name"] for p in spots if p["name"]))
            return dict(spots[0], name=" or ".join(names[:2]), role=role), None
        why = why or (f"sources give {what}s far apart" if spots else f"no {what} smaller than a country or province" if sts else f"no {what}")
    return None, why + ", and no usable place of death"


def main():
    w, atlas = World(), Atlas()
    must = json.loads((ROOT / "facts/must-have.json").read_text())
    renamed = json.loads((ROOT / "facts/renamed.json").read_text()) if (ROOT / "facts/renamed.json").exists() else {}
    WANTED.update({renamed.get(t, t): [] for t in must["people"] + must["events"]})
    portraits = json.loads((ROOT / "facts/portraits.json").read_text())
    faces = json.loads((ROOT / "public/portraits/faces.json").read_text())
    hidden = {r["q"] for r in rows(READ / "family.jsonl")} | {q for q, p in portraits.items() if p["portrait"].split("/")[-1] not in faces}
    citizen = {r["q"]: r["c"] for r in rows(READ / "citizen.jsonl")}
    stays = {r["q"]: r["s"] for r in rows(READ / "stays.jsonl") if r["s"]}
    spots = {r["q"]: r for r in rows(READ / "places.jsonl")}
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

    lifeless = defaultdict(list)
    people, events, clashes, seen, names, below, thrones = [], [], [], set(), {}, Counter(), defaultdict(list)
    for f in sorted(READ.glob("[0-9]*.jsonl")):
        for r in rows(f):
            if "c" not in r or r["q"] in seen:
                if "few" in r:
                    refused["fewer than 5 Wikipedias, and never ruled"] += 1
                continue
            seen.add(r["q"])
            if r["q"] in portraits:
                names[r["q"]] = r.get("n")
            if r.get("w") in WANTED:
                WANTED[r["w"]].append("found")
            c = r["c"]
            person = any(s[0] in PERSON for s in c.get("P31", []))
            r["n"] = called(r, person)
            if not r["n"]:
                no("no English name", r)
                continue
            if person:
                shown, barred, land = [], [], citizen.get(r["q"], [])
                terms = reigns(r, w, offices, heads.get(r["q"], []))
                for t in terms:
                    t["only"] = len({x["office"] for x in terms if "why" not in x}) == 1
                    if "why" in t:
                        no(t["why"], r)
                        continue
                    if t["startYear"] > LAST:
                        continue
                    s, why = seat(t, w, atlas, land)
                    if not s:
                        no(why, r)
                        if "below" in t:
                            below[t["below"]] += 1
                        if set(t["realms"]) & set(land):
                            barred.append(t)
                        if "clash" in t:
                            clashes.append((r["f"], r["n"], *t["clash"]))
                        continue
                    t.update(s, own=s["realmQ"] in land, area=area(s["drawn"], max(t["startYear"], -3000)))
                    shown.append(t)
                shown, extra = one_seat(shown, barred)
                refused["another throne held at the same time, shown at the best known"] += extra
                own, why = rules.lived(c, shown) if shown else ({}, None)
                if why:
                    lifeless[why].append((r["f"], r["n"], r["q"]))
                for i, t in enumerate(shown):
                    if w.crown(t.get("officeQ")):
                        thrones[t["drawn"], tuple(t["at"])].append((t["exact"], t["startYear"], min(t["endYear"], LAST), len(people), r))
                    people.append(dict(base(r, portraits, hidden, i), kind="ruler", category=t["realm"], drawn=on_map(t, w, atlas) or [t["drawn"]], office=t["office"], startYear=t["startYear"], endYear=min(t["endYear"], LAST),
                                       **{k: True for k in ("ongoing", "approx", "vague", "oneOf") if t.get(k)}, **({"sure": t["sure"]} if "sure" in t else {}), lng=t["at"][0], lat=t["at"][1], place=t["place"], placeRole="seat", **own))
                if shown:
                    continue
                if r["f"] < WIKIS:
                    no("fewer than 5 Wikipedias, and no reign that can be shown", r)
                    continue
                life, why = rules.life(c)
                if not life:
                    no(why, r)
                    continue
                if rules.gap(life["startYear"], life["endYear"]) < 8:
                    no("lived less than eight years, which the site's own check takes for a wrong date", r)
                    continue
                p, why = home(r, w)
                if not p:
                    no(why, r)
                    continue
                doubt = {"disputed": True} if any(s[0] == "Q21070568" for s in c["P31"]) else {}
                went = stays_of(r["q"], stays, spots, life)
                people.append(dict(base(r, portraits, hidden), kind="figure", **life, **doubt, **({"stays": went} if went else {}), lng=p["at"][0], lat=p["at"][1], place=p["name"], placeRole=p["role"]))
            elif r["q"] in roots:
                kind = next(k for q, k in KINDS if q in roots[r["q"]])
                # an object is dated by when it was found, not by when it was made
                t, why = rules.when({"P585": c["P575"]} if kind == "discovery" and "P575" in c else c)
                if not t:
                    no(why, r)
                    continue
                if t["startYear"] > LAST or t["endYear"] < -3000:
                    no("outside the years of the map", r)
                    continue
                if kind == "ancient city" and t["startYear"] > 1500:
                    no("filed as an ancient city, but founded after 1500", r)
                    continue
                same = rules.date(c, "P585")
                if t.get("open") and kind not in ("war", "revolution") and same[0] == "ok" and same[1] == same[2] == t["startYear"]:
                    t.pop("open")       # an earthquake that began on the day it is dated to was over that day
                p, why = where(r, w, kind)
                if not p:
                    no(why, r)
                    continue
                e = dict(base(r, {}, hidden), kind="event", category=kind, **t)
                e["endYear"] = min(e["endYear"], LAST)
                e.update({"wide": p == "wide" or p} if isinstance(p, str) else {k: v for k, v in dict(lng=p["at"][0], lat=p["at"][1], place=p["place"]).items() if v is not None})
                events.append(e)
    people = without_guests(people, thrones)
    trim(people)
    write(people, events)
    if hidden:
        credits(portraits, hidden, names)
    clashes.sort(reverse=True)
    have = {e.get("wp") for e in people + events}
    wanted = {t: "; ".join(dict.fromkeys(x for x in v if x != "found")) or ("found, but nothing said why it is not shown" if v else "the search did not find it") for t, v in WANTED.items() if t not in have}
    rulers = {p["id"].split("#")[0]: p for p in people if p["kind"] == "ruler"}
    lives = dict(rulers=len(rulers), both=sum("born" in p and "died" in p for p in rulers.values()), living=sum("living" in p for p in rulers.values()), born_only=sum("born" in p and "died" not in p and "living" not in p for p in rulers.values()),
                 died_only=sum("born" not in p and "died" in p for p in rulers.values()), neither=sum("born" not in p and "died" not in p for p in rulers.values()),
                 left_out={k: dict(count=len(v), best_known=[x[1:] for x in sorted(v, reverse=True)[:40]]) for k, v in lifeless.items()})
    ids = Counter(p["kind"] for p in {p["id"].split("#")[0]: p for p in people}.values())
    scope = dict(found=len(seen) + refused["fewer than 5 Wikipedias, and never ruled"], people_shown=sum(ids.values()), ruler_people=ids["ruler"], wanted=wanted, ohm_shapes=ohm_count())
    report = dict(**scope, people=len(people), rulers=sum(p["kind"] == "ruler" for p in people), events=len(events), pinned=sum("wide" not in e for e in events),
                  kinds=Counter(e["category"] for e in events), refused=dict(refused.most_common()), examples={k: [x[1:] for x in v] for k, v in examples.items()}, clashes=clashes[:400], clash_count=len(clashes), lives=lives, below=[[*k, n] for k, n in below.most_common(60)])
    (ROOT / "facts/people-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k not in ("examples", "clashes", "below")}, ensure_ascii=False, indent=1))


def without_guests(people, thrones):
    """Two crowns in one capital at once: the one whose state the map draws there is shown,
    and one matched only through related states, or by a title that names no state, is not. The last Abbasid caliphs lived in
    Cairo, but the Mamluk sultans ruled there."""
    out = set()
    for held in thrones.values():
        own = [(a, b) for exact, a, b, *_ in held if exact]
        for exact, a, b, i, r in held:
            if not exact and any(x <= a and b <= y or min(b, y) - max(a, x) > 1 for x, y in own):
                out.add(i)
                no("another state's ruler is recorded in that capital at the time", r)
    return [p for i, p in enumerate(people) if i not in out]


def ohm_count():
    p = ROOT / ".cache/work/sources.pkl"
    if not p.exists():
        return 0
    import pickle
    s = pickle.loads(p.read_bytes())
    return len(s["ohm"]) + len(s["refused"])


def credits(portraits, hidden, names):
    """No portrait of Muhammad or his family is kept, nor one without a face to see (scripts/app/faces.py), and every one that is kept is credited."""
    keep = {q: p for q, p in portraits.items() if q not in hidden}
    for q in set(portraits) - set(keep):
        for f in (ROOT / "public").rglob(portraits[q]["portrait"].split("/")[-1]):
            f.unlink()
    (ROOT / "facts/portraits.json").write_text(json.dumps(keep, ensure_ascii=False))
    page = ROOT / "CREDITS.md"
    head = page.read_text().split("## Portraits (")[0]
    lines = sorted(f"- **{names.get(q, q)}**: {html.unescape(p['portraitCredit'])}" for q, p in keep.items())
    page.write_text(head + f"## Portraits ({len(keep)})\n\nFrom Wikimedia Commons. Only images whose licence reads as public domain or\nCreative Commons are used. Everybody else has an icon.\n\n" + "\n".join(lines) + "\n")


def rules_iso(t):
    """The query service counts 1 BCE as year 0; records count it as -1."""
    m = re.match(r"^-?\d+", t)
    if not m:
        return "?"      # recorded as not known
    y = int(m[0])
    y = y if y > 0 else y - 1
    return f"{'+' if y > 0 else '-'}{abs(y):04d}-00-00"


def reigns_file(people, names):
    """Who was in power, by period: enough to list them under the state on the map, and to find the whole record."""
    (OUT / "reigns").mkdir(exist_ok=True)
    rulers = [p for p in people if p["kind"] == "ruler"]
    for n, (a, z) in enumerate(zip(CUTS, CUTS[1:])):
        out = []
        for e in sorted((p for p in rulers if p["startYear"] < z and p["endYear"] >= a), key=lambda p: (-p["prominence"], p["id"])):
            more = {k: e[k] for k in ("born", "died", "lifeApprox", "lifeVague", "approx", "vague", "sure") if k in e}
            out.append([e["name"], "r", e["startYear"], e["endYear"], e["prominence"], e["id"], *names[e["id"]][0], e["drawn"], e["office"], e["lng"], e["lat"], more])
        (OUT / f"reigns/{n}.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))


def pack(e):
    """Leaves out what the app can fill in: most records are people shown at their birthplace, under the name of their article."""
    e = dict(e)
    e.pop("drawn", None)        # reigns/ has it
    if e.get("wp") == e["name"]:
        del e["wp"]
    elif "wp" not in e:
        e["wp"] = 0
    if e["kind"] == "figure":
        del e["kind"]
        if e["placeRole"] == "born":
            del e["placeRole"]
    return e


def seen_from(e):
    """Somebody known only by the place they died is shown there in that year alone."""
    return e["endYear"] if e.get("placeRole") == "died" else e["startYear"]


def write(people, events):
    for d in ("time", "names"):
        shutil.rmtree(OUT / d, ignore_errors=True)
        (OUT / d).mkdir(parents=True)
    dump = lambda p, x: p.write_text(json.dumps(x, ensure_ascii=False, separators=(",", ":")))
    rank = lambda e: (-e["prominence"], e["id"])
    dump(OUT / "people.json", [{k: v for k, v in p.items() if k != "drawn"} for p in sorted((p for p in people if p.get("wp")), key=rank)[:FIRST_PEOPLE]])
    dump(OUT / "events.json", sorted((e for e in events if "wide" not in e), key=rank)[:FIRST_EVENTS])
    index, names = [], defaultdict(list)
    for n, (a, z) in enumerate(zip(CUTS, CUTS[1:])):
        live = sorted((e for e in people + events if seen_from(e) < z and e["endYear"] >= a), key=rank)
        wide = [e for e in live if "wide" in e]
        pins = [e for e in live if "wide" not in e]
        dump(OUT / f"time/{n}.json", [pack(e) for e in pins[:TOP] + wide])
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
            dump(OUT / f"time/{n}-{k}.json", [pack(e) for e in rs])
            for e in rs:
                names[e["id"]].append((n, k))
        split(pins[TOP:], -180, -90, 180.001, 90.001)
        index.append(dict(**{"from": a, "to": z - 1}, cells=cells))
    dump(OUT / "time/index.json", index)
    reigns_file(people, names)
    # how much there is, by place and by year
    grid = Counter((math.floor(e["lng"] / 5) * 5 + 2.5, math.floor(e["lat"] / 5) * 5 + 2.5) for e in people + events if "wide" not in e)
    ordinal = lambda y: (y - 1 if y > 0 else y) + 3000
    steps = np.zeros(ordinal(LAST) + 2, dtype=int)
    counted = set()
    for p in people:        # everybody once, for the years they lived; a ruler with no known life, for the reign
        q = p["id"].split("#")[0]
        if q in counted:
            continue
        counted.add(q)
        if p["kind"] == "figure" and p.get("sure") == []:
            continue            # no year in which they were certainly alive
        a, z = p["sure"] if p["kind"] == "figure" and "sure" in p else (p.get("born", p["startYear"]), p.get("died", LAST if p.get("living") else p["endYear"]))
        steps[max(ordinal(a), 0)] += 1
        steps[max(ordinal(z), -1) + 1] -= 1
    dump(OUT / "time/cover.json", dict(total=len(people) + len(events), since1800=sum(e["startYear"] >= 1800 for e in people + events), first=-3000,
                                       grid=[[x, y, n] for (x, y), n in sorted(grid.items())], people=np.cumsum(steps)[:-1].tolist()))
    # search: a file for every three letters a word can start with, and the best known for every two
    shards = defaultdict(dict)
    for e in people + events:
        row = [e["name"], "rfe"[("ruler", "figure", "event").index(e["kind"])], e["startYear"], e["endYear"], e["prominence"], e["id"], *names[e["id"]][0]] if names[e["id"]] else None
        for word in set(plain(e["name"]).split()) if row else ():
            if len(word) >= 2:
                shards[word[:2]][e["id"]] = shards[word[:3]][e["id"]] = row
    for k, v in shards.items():
        dump(OUT / f"names/{k}.json", sorted(v.values(), key=lambda x: -x[4])[:500 if len(k) == 2 else None])


if __name__ == "__main__":
    main()
