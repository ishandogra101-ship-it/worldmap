"""Cities from Reba, Reitsma and Seto: 6,000 years of listed city populations.

Two lists were digitised, Chandler's and Modelski's. Each gives a city's people in
certain years. A city is drawn around the years it is listed for and between
listings that follow each other. Leaving a list does not mean a city was abandoned.
"""
import collections, csv, json, math, re
from common import LAST, ROOT, SRC, WORK, from_hist, show

AROUND = 25    # a listing for "1000" stands for the years this near it
JOIN = 250     # the widest gap between two neighbouring tables in the lists
NEAR = 25      # km: the same name this close is the same city in both lists


def km(a, b):
    return 6371 * math.hypot(math.radians(a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), math.radians(a[1] - b[1]))


def slip(pops, ys, i):
    """Whether a listing cannot stand beside the ones before and after it.

    Montevideo has 1,430,000 people in 1975 and 13,303,000 in 2000: a digit too many.
    Which figure was meant cannot be known, so the listing is left out and not mended.
    """
    n = pops[ys[i]][0]
    near = [j for j in (i - 1, i + 1) if 0 <= j < len(ys) and abs(ys[j] - ys[i]) <= JOIN]
    side = [(pops[ys[j]][0], abs(ys[j] - ys[i])) for j in near]
    if not side:
        return 0
    lo, hi = min(m for m, _ in side), max(m for m, _ in side)
    up, down = n / hi, lo / n
    if len(side) == 1:                                       # the last listing: ten times the one before, within a lifetime
        return up if i == len(ys) - 1 and up >= 5 and side[0][1] <= 30 and 0.75 <= n / 10 / hi <= 1.33 else 0
    if any(pops[ys[j]][1] != pops[ys[i]][1] for j in near):  # two lists that count differently are no proof of a slip
        return 0
    if up >= 5 or up >= 3.5 and max(g for _, g in side) <= 30:
        return up
    # a city can lose most of its people in a year and win them back, so a dip has to be deeper, or a zero short
    return down if down >= 7 or down >= 5 and lo <= n * 10 <= hi * 1.05 else 0


def towns():
    """Every present-day town in the search index, from GeoNames, by whole degree."""
    out = collections.defaultdict(list)
    for f in (ROOT / "public/data/search/towns").glob("*.json"):
        for t in json.loads(f.read_text()):
            out[math.floor(t[3]), math.floor(t[2])].append((t[3], t[2], t[4], t[1][:2]))
    return out


def around(today, at, reach):
    """The present-day towns within so many whole degrees of a place."""
    x, y = math.floor(at[0]), math.floor(at[1])
    return [t for i in range(-reach, reach + 1) for j in range(-reach, reach + 1) for t in today.get((x + i, y + j), ())]


def astray(c, today, codes):
    """Why a city cannot be where its list puts it, or None.

    Hamilton in Canada is listed at 79.9 east, in the middle of Asia: the minus sign is missing.
    Minneapolis is listed among the small towns of Missouri, six degrees too far south.
    """
    code = codes.get({"United States of America": "United States"}.get(c["country"], c["country"]))
    lng, lat = c["at"]
    if code and code not in {t[3] for t in around(today, c["at"], 2)} and code in {t[3] for t in around(today, (-lng, lat), 2)}:
        return "east and west are mixed up"
    y = max(c["pops"])
    if y >= 1950:
        near = [t[2] for t in around(today, c["at"], 1) if km(c["at"], t[:2]) < 40]
        if c["pops"][y][0] > 10 * max(near, default=0):
            return "no town of that size is there"
    return None


def stretches(ys):
    """The listed years, cut where two that follow each other are too far apart."""
    runs = [[ys[0]]]
    for a, b in zip(ys, ys[1:]):
        runs[-1].append(b) if b - a <= JOIN else runs.append([b])
    return runs


def main():
    today = towns()
    codes = {f[4]: f[0] for f in (l.split("\t") for l in open(ROOT / ".cache/geonames/countryInfo.txt", encoding="utf-8") if not l.startswith("#"))}
    cities, note = [], collections.Counter()
    differ = []
    for f, who in (("chandler", "C"), ("ancient", "M"), ("modern", "M")):
        for r in csv.DictReader(open(SRC / f"cities/{f}.csv", encoding="latin-1")):
            pops = {}
            for k, v in r.items():
                m = re.match(r"(BC|AD)_(\d+)$", k or "")
                v = re.sub(r"[^\d.]", "", v or "")
                if m and v and float(v) > 0:
                    pops[from_hist(int(m[2]) * (-1 if m[1] == "BC" else 1))] = round(float(v))
            note["rows"] += 1
            try:
                at = (float(r["Longitude"]), float(r["Latitude"]))
            except ValueError:
                note["no location"] += 1
                continue
            if not pops:
                note["no population in any year"] += 1
                continue
            name = re.sub(r"\s+", " ", r["City"].strip())
            twin = next((c for c in cities if c["name"].casefold() == name.casefold() and km(c["at"], at) < NEAR), None)
            if twin:
                note["same city in both lists"] += 1
            else:
                twin = dict(name=name, other=r["OtherName"].strip(), country=r["Country"].strip(), at=at, sure=int(r["Certainty"]), pops={})
                cities.append(twin)
            for y, n in pops.items():
                if y in twin["pops"] and twin["pops"][y][1] != who and max(n, twin["pops"][y][0]) > 1.5 * min(n, twin["pops"][y][0]):
                    differ.append((name, show(y), twin["pops"][y][0], n))
                twin["pops"].setdefault(y, (n, who))
    out, left = [], []
    many, used = 0, set()
    for c in cities:
        # numbered as if nothing was left out, so a link somebody has shared goes on opening the same city
        ids = {}
        for run in stretches(sorted(c["pops"])):
            if from_hist(show(min(run[-1] + AROUND, LAST))) >= from_hist(show(max(run[0] - AROUND, from_hist(-3000)))):
                ids.update((y, f"c{many}") for y in run)
                many += 1
        while True:             # the worst first: beside it a right figure can look wrong
            ys = sorted(c["pops"])
            bad = max(range(len(ys)), key=lambda i: slip(c["pops"], ys, i))
            if not slip(c["pops"], ys, bad):
                break
            near = [[show(ys[j]), c["pops"][ys[j]][0]] for j in (bad - 1, bad + 1) if 0 <= j < len(ys)]
            left.append(dict(city=c["name"], year=show(ys[bad]), listed=c["pops"].pop(ys[bad])[0], beside=near))
        # a listing for our own time that nothing earlier bears out, five times what the biggest town there has now:
        # it counts a whole county, or has a digit too many
        if ys[-1] >= 1975 and (len(ys) == 1 or ys[-1] - ys[-2] > 50):
            x, y = (math.floor(v) for v in c["at"])
            near = [n for i in (-1, 0, 1) for j in (-1, 0, 1) for lng, lat, n, _ in today.get((x + i, y + j), ()) if km(c["at"], (lng, lat)) < 40]
            if near and c["pops"][ys[-1]][0] > 5 * max(near):
                left.append(dict(city=c["name"], year=show(ys[-1]), listed=c["pops"].pop(ys.pop())[0], townToday=max(near)))
                if not ys:
                    continue
        why = astray(c, today, codes)
        if why:
            left.append(dict(city=c["name"], year="all", place=list(c["at"]), why=why))
            continue
        for run in stretches(ys):
            top = max(c["pops"][y][0] for y in run)
            e = dict(id=None, kind="city", name=c["name"], category=c["country"], startYear=show(max(run[0] - AROUND, from_hist(-3000))), endYear=show(min(run[-1] + AROUND, LAST)),
                     lng=round(c["at"][0], 4), lat=round(c["at"][1], 4), prominence=round(max(1, min(99, 20 * math.log10(max(top, 1) / 300)))),
                     pops=[[show(y), *c["pops"][y]] for y in run])
            if c["other"]:
                e["other"] = c["other"]
            if c["sure"] > 1:
                e["placeUnsure"] = c["sure"]
            if from_hist(e["endYear"]) >= from_hist(e["startYear"]):
                e["id"] = ids[run[0]] if ids[run[0]] not in used else ids[run[0]] + "b"
                used.add(e["id"])
                out.append(e)
    note["listings that cannot be right"] = len(left)
    (ROOT / "facts/cities-left-out.json").write_text(json.dumps(dict(note="Listings of people in a city that cannot stand beside the ones before and after them, found by scripts/pipeline/cities.py and not shown.", list=sorted(left, key=lambda x: (x["city"], str(x["year"])))), ensure_ascii=False, indent=1) + "\n")
    note["cities"], note["stretches shown"] = len(cities), len(out)
    (ROOT / "public/data/cities.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    (WORK / "cities.json").write_text(json.dumps(dict(note=note, differ=differ)))
    print(dict(note), "| lists differ by half or more:", len(differ), differ[:8])


if __name__ == "__main__":
    main()
