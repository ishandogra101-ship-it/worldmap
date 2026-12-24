"""365 puzzles for Same Sky, chosen by rule, and the pairs that open the app.

  .cache/venv/bin/python scripts/app/pairs.py mend pictures   replace only the rounds that break a rule
  .cache/venv/bin/python scripts/app/pairs.py 200 pictures held   keep the first thirty and plan the rest again
  .cache/venv/bin/python scripts/app/pairs.py 230 pictures    choose them, write facts/same-sky.json, and print the first 30
    (samesky.py makes one file a day from that list; check-sky.mjs checks them all again)

The rules, from the brief: both widely known, with a picture, exact dates and a birthplace on the map; far
apart by region and field, or alive together only briefly because one was old and the other young; at least
five shared years; an Indian person twice in every seven days; nobody twice within six months.
"""
import json, math, multiprocessing, random, re, sys, time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "scripts/app"), str(ROOT / "scripts/wikidata")]
import samesky as s  # noqa: E402

DAYS = 365
CRIMES = {"crime against humanity", "war crime", "genocide", "mass murder", "torture", "murder", "rape", "child sexual abuse", "sex trafficking", "terrorism", "sexual assault", "homicide", "ethnic cleansing", "crime against peace", "kidnapping"}
FIELDS = {      # the first of these words in the short description decides
    "ruler": "king queen emperor empress sultan tsar tsarina monarch pharaoh caliph shah khan maharaja prince princess duke duchess archduchess consort shogun rani empress-consort",
    "politics": "jurist politician president minister statesman stateswoman chancellor revolutionary activist lawyer diplomat leader suffragette suffragist abolitionist governor senator first revolutionist reformer",
    "war": "general military admiral commander officer soldier marshal warrior spy samurai fighter",
    "science": "physicist chemist mathematician astronomer biologist inventor engineer physician naturalist botanist scientist economist geneticist zoologist psychologist psychoanalyst psychiatrist neurologist surgeon nurse geologist astrophysicist primatologist cosmologist computer biochemist microbiologist bacteriologist virologist logician doctor polymath anthropologist mechanic",
    "words": "writer poet novelist playwright author journalist essayist dramatist diarist lyricist storyteller fabulist poetess philologist",
    "thought": "philosopher theologian religious saint pope monk spiritual guru missionary mystic bishop archbishop priest reformer sociologist historian nun preacher cardinal swami",
    "art": "painter sculptor artist architect photographer designer printmaker draughtsman draftsman potter cartoonist illustrator couturier",
    "music": "composer musician singer pianist songwriter rapper violinist guitarist conductor sitarist soprano tenor singer-songwriter drummer bandleader rock",
    "screen": "actor actress film comedian dancer model comic magician filmmaker showman entertainer performer director",
    "sport": "footballer boxer cyclist racing chess tennis basketball athlete baseball wrestler golfer sprinter football runner cricketer swimmer driver",
    "explorer": "explorer navigator astronaut aviator cosmonaut mountaineer sailor pilot traveller traveler seafarer aviation",
    "business": "businessman entrepreneur industrialist businesswoman magnate banker executive founder philanthropist",
}
FIELD_OF = {w: f for f, ws in FIELDS.items() for w in ws.split()}
SAY = {"ruler": "Ruled a country", "politics": "Politics", "war": "War", "science": "Science", "words": "Writing", "thought": "Ideas and belief", "art": "Art", "music": "Music", "screen": "Stage and screen", "sport": "Sport", "explorer": "Exploring", "business": "Business"}
INDIA = {"India", "British Raj", "Dominion of India", "Mughal Empire", "Maratha Empire", "Kingdom of Mysore", "Kingdom of Thiruvithamkoor", "Mewar", "Company rule in India", "Sikh Empire"}


def field(desc, did):
    for w in re.findall(r"[a-z][a-z-]+", (desc or "").lower()):
        w = w[:-1] if w.endswith("s") and w[:-1] in FIELD_OF else w
        if w in FIELD_OF:
            return FIELD_OF[w]
    n = Counter(FIELD_OF[w] for d in did for w in d.lower().split() if w in FIELD_OF)
    return n.most_common(1)[0][0] if n else None


def region(lng, lat):
    if lat < -10 and lng > 110 or lng > 160 and lat < 0: return "Oceania"
    if lng < -30:       # the Rio Grande runs from El Paso down to the sea
        south = 32.53 if lng < -114.8 else 31.3 if lng < -106.5 else 31.8 - .628 * (lng + 106.5) if lng < -97.1 else 24.3
        return "North America" if lat > south else "Latin America"
    if lat > 36 and lng < 0 or 23 < lng < 27 and lat > 34.7: return "Europe"
    if 60 < lng < 98 and 5 < lat < 37: return "South Asia"
    if lng >= 98 and lat >= 21 and not (lng < 100 and lat < 28): return "East Asia" if lat < 50 else "Russia"
    if lng >= 92 and lat < 28: return "South-East Asia"
    if 25 < lng < 63 and 12 < lat < 42 and not (lng < 29.5 and lat > 36.2) and not (lng < 34.2 and lat < 31.8): return "Middle East"
    if lat < 37.3 and -20 < lng < 52 and not (lat > 34.5 and lng > 11.8): return "Africa"
    if lng > 28 and lat > 42: return "Russia"
    return "Europe"


def days(a, b):
    """Whole years from one exact day to another."""
    return b[0] - a[0] - (1 if a[0] < 0 < b[0] else 0) - (b[1:] < a[1:])


def shifted(d, n):
    """The same day n days on, near enough to see whether an age depends on which calendar a date is in."""
    t = d[0] * 372 + (d[1] - 1) * 31 + d[2] - 1 + n
    return [t // 372, t % 372 // 31 + 1, t % 31 + 1]


def refused():
    r = json.loads((ROOT / "facts/same-sky-refuse.json").read_text())
    return {n for k, v in r.items() if isinstance(v, list) for n in v}, set(r["kept_although_convicted"])


UNFIT = r"serial killer|perpetrator|murderer|mobster|gangster|drug lord|Nazi|war criminal|dictator|sex offender|terroris|cult leader|assassin\b|outlaw"


def unwelcome(q, name, what, facts, no):
    """Whether the game itself never puts this person forward."""
    return name in no[0] or name not in no[1] and bool(CRIMES & set(facts["crime"].get(q, []))) or bool(re.search(UNFIT, what))


def load():
    facts, views = (json.loads((ROOT / f".cache/sky/{n}.json").read_text()) for n in ("facts", "views"))
    no, why, out = refused(), Counter(), []
    for row, e, b, d, at, about in s.people():
        q, c = row["q"], row["c"]
        if "intro" not in views.get(q, {}):
            continue
        p = dict(q=q, name=e["name"], what=s.clean(e.get("description")), wp=e.get("wp", e["name"]), born=s.day(c, "P569"), died=s.day(c, "P570"), lng=at[0], lat=at[1], place=at[2],
                 views=views[q]["views"], intro=views[q]["intro"], pic=facts["pic"][q][0].split("FilePath/")[1].rstrip(">"), f=row["f"],
                 seat=[e["lng"], e["lat"], e.get("place")] if e.get("kind") == "ruler" and e.get("placeRole") == "seat" else None)
        if unwelcome(q, p["name"], p["what"], facts, no): why["refused"] += 1; continue
        if p["died"][0] > 2022: why["died in the last few years"] += 1; continue
        if not 0 < days(p["born"], p["died"]) < 100: why["age"] += 1; continue
        # the article must give both years too
        head = re.sub(r"\s+", " ", p["intro"])[:700]
        if not all(re.search(rf"(?<!\d){abs(y)}(?!\d)", head) for y in (p["born"][0], p["died"][0])): why["article gives other years, or none"] += 1; p["odd"] = 1; odd.append((p["name"], p["born"], p["died"], head[:160])); continue
        # "c. 1451", "1828 or 1835", "baptised": the article itself is not sure of the day
        if re.search(r"\bc\. ?(?:\d|[A-Z][a-z]+ \d)|\bcirca\b|\bbetween \d|\d\d\d\d,? ?(?:/|or) ?\d|[Dd]isputed|[Bb]apti[sz]ed (?:on )?\d|[Pp]robably|[Pp]ossibly|uncertain|\bca\. ?\d", re.split(r"\)[,;]? (?:was|is|also|known|better|served|reigned|of)\b", head)[0][:420]): why["article is not sure of a date"] += 1; unsure.append((p["name"], head[:170])); continue
        p["field"] = "ruler" if p["seat"] else field(p["what"], facts["did"].get(q, []))
        if not p["field"]: why["no field"] += 1; continue
        p["fame"] = math.log(p["views"] + 1) + .6 * math.log(p["f"] / 60)
        p["region"] = region(p["lng"], p["lat"])
        told = p["what"] + " " + p["intro"][:260]
        p["indian"] = (p["region"] == "South Asia" and bool(INDIA & set(facts["of"].get(q, [])) or re.search(r"Indian|Bengali|Mughal|Maratha|Sikh|Hindu|Hindi|India\b|Mysore", told)) and not re.search(r"Pakistan|Bangladesh|Nepal|Sri Lanka|Afghan|British|Irish|English|Anglo|Aga Khan", p["what"]) and p["name"] != "Buddha"
                       and not ("United Kingdom" in facts["of"].get(q, []) and "Indian" not in p["what"]) or p["name"] == "Mother Teresa")
        p["indian"] = bool(p["indian"])
        out.append(p)
    print(len(out), "people who may be used;", dict(why), "; Indian", sum(p["indian"] for p in out))
    return out


odd, unsure = [], []
if __name__ == "__main__" and "look" in sys.argv:
    P = load()
    for x in odd: print("ODD", *x)
    for x in unsure: print("UNSURE", *x)
    print(Counter(p["field"] for p in P), Counter(p["region"] for p in P))
    for p in sorted(P, key=lambda p: -p["views"]): print(p["views"] // 1000, p["name"], "|", p["what"], "|", p["born"][0], p["died"][0], p["field"], p["region"], p["place"], "IN" if p["indian"] else "")


WEST = {"Europe", "North America", "Oceania"}


def km(a, b):
    return s.far((a["lng"], a["lat"]), (b["lng"], b["lat"]))


def fit(a, b):
    """How surprising two people are together, or None if a rule forbids them."""
    lo, hi = max(a["born"], b["born"]), min(a["died"], b["died"])
    shared = days(lo, hi) if hi > lo else -1
    if shared < 5: return None
    first, last = (a, b) if a["died"] < b["died"] else (b, a)
    age = days(last["born"], first["died"])
    # the line at the end must be true in the old calendar and in the new one
    if len({days(last["born"], shifted(first["died"], n)) for n in (-13, 0, 13)}) > 1: return None
    apart = abs(days(min(a["born"], b["born"]), max(a["born"], b["born"])))
    dist, other = km(a, b), a["field"] != b["field"] and {a["field"], b["field"]} not in ({"ruler", "politics"}, {"ruler", "war"}, {"politics", "war"}, {"music", "screen"})
    cross = a["region"] != b["region"] and dist > 2500
    brief = shared <= 14 and apart >= 50
    if not (cross and other or brief and (other or cross)): return None
    if dist < 300: return None          # the two lights would be one
    fame = min(a["fame"], b["fame"]) * .7 + (a["fame"] + b["fame"]) * .15
    score = fame * 2.2 + min(dist, 9000) / 3500 + 1.2 * other + 1.6 * ((a["region"] in WEST) != (b["region"] in WEST)) + 2.6 * brief + (1.8 if 28 <= apart else .8 if apart >= 18 else -4 if hi[0] > 1900 else -1)
    if dist < 1500: score -= 2.5
    score -= max(0, age - 32) * (.08 if hi[0] > 1900 else .02)      # "57 when he died" surprises nobody
    score += 1.1 if hi[0] < 1850 else .4 if hi[0] < 1920 else -.6
    return score, shared, age, last["name"], first["name"], dist, brief


def band(a, b):
    """Which stretch of history the shared years are in."""
    y = (max(a["born"][0], b["born"][0]) + min(a["died"][0], b["died"][0])) // 2
    return 0 if y < 1700 else 1 if y < 1800 else 2 if y < 1900 else 3


def flat():
    """Pairs that keep the rules and still fall flat, put aside by hand."""
    return {frozenset(x[:2]) for x in json.loads((ROOT / "facts/same-sky-flat.json").read_text())["pairs"]}


def all_fits(P):
    fits, dull = {}, flat()
    for i, a in enumerate(P):
        for j in range(i + 1, len(P)):
            f = fit(a, P[j])
            if f and frozenset((a["q"], P[j]["q"])) not in dull: fits[i, j] = fits[j, i] = (f[0] - 4 * (a["region"] == P[j]["region"] and f[0] < 31), f[6], band(a, P[j]))
    print(len(fits) // 2, "pairs keep every rule")
    return fits


def choose(P, fits, seconds, seed, held=None):
    """All 365 days at once. Start anywhere, then change one person or swap two days, a great many times, and
    keep what makes the whole year better. Somebody may come a second time, half a year after the first.
    held: {day: [a, b]} are days that stay as they are."""
    rnd = random.Random(seed)
    # two Indian people in any seven days: the second and fifth day of each week, and the last day of the year
    slot = [d == DAYS - 1 or d % 7 in (1, 4) for d in range(DAYS)]
    friends = {}
    for i, j in fits: friends.setdefault(i, []).append(j)
    everybody = list(friends)
    ind = [p["indian"] for p in P]
    yank = [p["region"] == "North America" and p["field"] == "ruler" for p in P]
    day, on = [[]] * DAYS, {i: [] for i in range(len(P))}
    late = lambda i, d: all(min(abs(d - x), DAYS - abs(d - x)) >= 182 for x in on[i] if x != d)

    def somebody(want, d, but=None):
        """Anybody to start with: best somebody new, else somebody from half a year away, else whoever is left."""
        who = [i for i in everybody if ind[i] == want and i != but and len(on[i]) < 2]
        return rnd.choice([i for i in who if not on[i]] or [i for i in who if late(i, d)] or who)
    held = held or {}
    for d, x in held.items():
        day[d] = list(x)
        for i in x: on[i].append(d)
    for d in [d for d in (DAYS - 1, *range(DAYS - 1)) if d not in held]:      # the last day first: nobody from half a year before fits it
        a = somebody(slot[d], d); on[a].append(d)
        b = somebody(False, d, a); on[b].append(d); day[d] = [a, b]

    def one(d):
        a, b = day[d]
        f = fits.get((a, b)) or (-60, 0, 3)
        if not late(a, d) or not late(b, d): return f[0] - 60, *f[1:]
        # the same two never meet twice
        return (f[0] - 40, *f[1:]) if len(on[a]) > 1 and len(on[b]) > 1 and set(on[a]) == set(on[b]) else f

    def near(d):
        """The day after should not feel like the day before."""
        A, B, v = day[d], day[(d + 1) % DAYS], 0
        for x in A:
            for y in B:
                if P[x]["field"] == P[y]["field"]: v -= .5
                if P[x]["region"] == P[y]["region"]: v -= .25
        return v - 1.6 * (one(d)[2] == one((d + 1) % DAYS)[2]) - .8 * (one(d)[2] == one((d + 2) % DAYS)[2])

    def about(ds):
        return sum(one(d)[0] - 1.5 * (len(on[day[d][0]]) > 1) - 1.5 * (len(on[day[d][1]]) > 1) for d in ds) + sum(near(x) for x in {(d - k) % DAYS for d in ds for k in (0, 1, 2)})
    most = {0: 75, 1: 65, 2: 105, 3: 150}

    def whole(N):
        """Not all children at a deathbed, not all the last hundred years, not all American."""
        return -6 * (max(0, N["brief"] - 215) + sum(max(0, N[k] - m) for k, m in most.items()) + max(0, N["North America"] - 180) + max(0, N["Europe"] - 245) + max(0, N["yank"] - 18)
                     + max(0, N["ruler"] - 150) + max(0, N["screen"] - 85) + max(0, N["music"] - 80) + max(0, N["words"] - 125))
    N = Counter()

    def tally(d, k):
        x = one(d); N["brief"] += k * bool(x[1]); N[x[2]] += k
        for i in day[d]: N[P[i]["region"]] += k; N[P[i]["field"]] += k; N["yank"] += k * yank[i]
    for d in range(DAYS): tally(d, 1)
    step, kept, begun = 0, 0, time.time()
    while True:
        if step % 1000 == 0:
            left = 1 - (time.time() - begun) / seconds
            if left <= 0: break
            heat = 5 * left ** 3 + .03
        step += 1
        d = rnd.randrange(DAYS)
        if d in held: continue
        if rnd.random() < .75:
            k = rnd.randrange(2)
            old, stays = day[d][k], day[d][1 - k]
            if rnd.random() < .3:       # somebody from half a year away
                new = rnd.choice(day[(d + rnd.choice((182, 183))) % DAYS])
                if (stays, new) not in fits: continue
            else: new = rnd.choice(friends[stays])
            if new in (old, stays) or slot[d] != (ind[new] or ind[stays]) or not late(new, d) or len(on[new]) > 1: continue
            before, was = about([d]), whole(N)
            tally(d, -1); day[d][k] = new; on[old].remove(d); on[new].append(d); tally(d, 1)
            gain = about([d]) - before + whole(N) - was
            if gain >= 0 or rnd.random() < math.exp(gain / heat): kept += 1
            else: tally(d, -1); day[d][k] = old; on[new].remove(d); on[old].append(d); tally(d, 1)
        else:
            e = rnd.randrange(DAYS)
            if e == d or e in held or slot[e] != slot[d]: continue
            before = about([d, e])

            def swap():
                for i in day[d]: on[i].remove(d)
                for i in day[e]: on[i].remove(e)
                day[d], day[e] = day[e], day[d]
                for i in day[d]: on[i].append(d)
                for i in day[e]: on[i].append(e)
            swap()
            if all(late(i, x) for x in (d, e) for i in day[x]):
                gain = about([d, e]) - before
                if gain >= 0 or rnd.random() < math.exp(gain / heat): kept += 1; continue
            swap()
    total = sum(one(d)[0] + near(d) for d in range(DAYS)) + whole(N)
    print(step, "tries,", kept, "kept, worth", round(total), dict(N), "; people", sum(bool(v) for v in on.values()), flush=True)
    # the better known of the two is the stranger, unless it was the stranger the time before
    out, been = [], set()
    for d, (a, b) in enumerate(day):
        if d not in held:
            if P[a]["fame"] > P[b]["fame"]: a, b = b, a
            if b in been and a not in been: a, b = b, a
        been.add(b); out.append((P[a], P[b]))
    return total, out


def openers(P, rounds, fits, many=60):
    """Pairs for the first screen: the most surprising that are not a round, nobody twice."""
    met, seen, out, bands = {frozenset((a["q"], b["q"])) for a, b in rounds}, set(), [], Counter()
    by = {p["q"]: p for p in P}
    out.append((by["Q83672"], by["Q935"])); seen |= {"Q83672", "Q935"}
    for (i, j), f in sorted(fits.items(), key=lambda x: -x[1][0]):
        a, b = P[i], P[j]
        if i > j or a["q"] in seen or b["q"] in seen or frozenset((a["q"], b["q"])) in met or bands[f[2]] >= many / 4 + 2: continue
        out.append((a, b) if a["fame"] > b["fame"] else (b, a)); seen |= {a["q"], b["q"]}; bands[f[2]] += 1
        if len(out) == many: break
    return out


def year_for(a, b):
    """A year both were alive, late enough for the younger one to be somebody, and with a map of its own."""
    lo, hi = max(a["born"][0], b["born"][0]) + 1, min(a["died"][0], b["died"][0]) - 1
    return hi if hi - lo < 12 else lo + (hi - lo) * 2 // 3


def mend(P, fits):
    """Keeps the plan as it is and puts the best free pair where somebody in it may no longer be used, or the pair falls flat."""
    d = json.loads((ROOT / "facts/same-sky.json").read_text()); at = {p["q"]: i for i, p in enumerate(P)}
    old = [(at.get(z["shown"]), at.get(z["stranger"])) for z in d["rounds"]]; on = {i: [] for i in range(len(P))}
    dull = flat(); old = [(None, None) if frozenset((z["shown"], z["stranger"])) in dull else x for x, z in zip(old, d["rounds"])]
    for n, x in enumerate(old):
        for i in x:
            if None not in x: on[i].append(n)
    met = {frozenset(x) for x in old} | {frozenset((at.get(z["shown"]), at.get(z["stranger"]))) for z in d["openers"]}
    for n in [n for n, x in enumerate(old) if None in x]:
        want = n == DAYS - 1 or n % 7 in (1, 4)
        free = lambda i: len(on[i]) < 2 and all(min(abs(n - x), DAYS - abs(n - x)) >= 182 for x in on[i])
        by = {P[i][k] for m in (n - 1, (n + 1) % DAYS) if None not in old[m] for i in old[m] for k in ("field", "region")}
        best = max(((i, j) for i, j in fits if free(i) and free(j) and (P[i]["indian"] or P[j]["indian"]) == want and P[i]["region"] != P[j]["region"] and fit(P[i], P[j])[2] <= 26 and frozenset((i, j)) not in met),
                   key=lambda x: fits[x][0] - 1.5 * sum(len(on[i]) for i in x) - .5 * sum(P[i][k] in by for i in x for k in ("field", "region")))
        a, b = sorted(best, key=lambda i: P[i]["fame"]); been = {x[1] for x in old}
        if b in been and a not in been: a, b = b, a
        old[n] = (a, b); met.add(frozenset(best)); on[a].append(n); on[b].append(n)
        print("round", n + 1, "is now", P[a]["name"], "and", P[b]["name"], round(fits[best][0], 1))
    rounds = [(P[a], P[b]) for a, b in old]
    gone = [z for z in d["openers"] if z["shown"] not in at or z["stranger"] not in at]
    keep = [(P[at[z["shown"]]], P[at[z["stranger"]]]) for z in d["openers"] if z not in gone]
    seen = {p["q"] for x in keep for p in x}
    more = [x for x in openers(P, rounds, fits, 400) if x[0]["q"] not in seen and x[1]["q"] not in seen][:len(gone)]
    print(len(gone), "opening pairs replaced"); return rounds, keep + more


if __name__ == "__main__" and "look" not in sys.argv:
    # read about often on English Wikipedia, or written about in most of the others: Hokusai is no search trend
    P = [p for p in load() if p["views"] >= (16_000 if p["indian"] else 85_000) or p["f"] >= 125 and p["views"] >= 30_000
         or p["died"][0] < 1850 and (p["views"] >= 50_000 or p["f"] >= 80 and p["views"] >= 15_000)]
    print(len(P), "of them known widely enough;", sum(p["indian"] for p in P), "Indian")
    if "pictures" in sys.argv:      # only people whose portrait is here, has been looked at and is free to use
        pics, none = json.loads((ROOT / ".cache/sky/pics.json").read_text()), json.loads((ROOT / "facts/same-sky-pictures.json").read_text())["none"]
        P = [p for p in P if (ROOT / ".cache/sky/pics" / p["q"]).exists() and p["q"] not in none and p["q"] in pics and "bad" not in pics[p["q"]]]
        print(len(P), "of them with a fair portrait;", sum(p["indian"] for p in P), "Indian")
    fits = all_fits(P)
    seconds = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 240
    if "mend" in sys.argv: rounds, first = mend(P, fits)
    else:
        held = {}
        if "held" in sys.argv:      # the first thirty have been seen and approved, apart from the flat ones and those picked by hand
            at = {p["q"]: i for i, p in enumerate(P)}; plan = json.loads((ROOT / "facts/same-sky.json").read_text())["rounds"][:30]
            held = {n: (at[z["shown"]], at[z["stranger"]]) for n, z in enumerate(plan)}
            held |= {int(n) - 1: (at[a], at[b]) for n, (a, b, _) in json.loads((ROOT / "facts/same-sky-flat.json").read_text())["chosen"].items()}
        with multiprocessing.get_context("fork").Pool(3) as pool:
            tries = pool.starmap(choose, [(P, fits, seconds, seed, held) for seed in (5, 6, 7)])
        print("three plans:", [round(t) for t, _ in tries])
        rounds = max(tries, key=lambda t: t[0])[1]
        first = openers(P, rounds, fits)
    people = {p["q"]: dict(name=p["name"], field=p["field"], region=p["region"], indian=p["indian"]) for pair in rounds + first for p in pair}
    row = lambda a, b: dict(shown=a["q"], stranger=b["q"], year=year_for(a, b))
    (ROOT / "facts/same-sky.json").write_text("{\n" + ",\n".join(f'"{k}": ' + (("[\n" + ",\n".join(json.dumps(x, ensure_ascii=False) for x in v) + "\n]") if isinstance(v, list) else "{\n" + ",\n".join(f'"{q}": ' + json.dumps(x, ensure_ascii=False) for q, x in sorted(v.items())) + "\n}")
                                                   for k, v in dict(rounds=[row(*x) for x in rounds], openers=[row(*x) for x in first], people=people).items()) + "\n}\n")
    for i, (a, b) in enumerate(rounds, 1):
        f = fit(a, b)
        if not f: print(i, a["name"], b["name"], "BREAKS A RULE"); continue
        print(f"{i:3} {f[0]:5.1f} {a['name']} ({a['born'][0]}-{a['died'][0]}, {a['field']}, {a['region']}) + {b['name']} ({b['born'][0]}-{b['died'][0]}, {b['field']}, {b['region']}) | {f[3]} was {f[2]} when {f[4]} died. {f[1]} shared, {round(f[5])} km")
