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


def main():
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
    out = []
    for c in cities:
        ys = sorted(c["pops"])
        runs = [[ys[0]]]
        for a, b in zip(ys, ys[1:]):
            runs[-1].append(b) if b - a <= JOIN else runs.append([b])
        for i, run in enumerate(runs):
            top = max(c["pops"][y][0] for y in run)
            e = dict(id=f"c{len(out)}", kind="city", name=c["name"], category=c["country"], startYear=show(max(run[0] - AROUND, from_hist(-3000))), endYear=show(min(run[-1] + AROUND, LAST)),
                     lng=round(c["at"][0], 4), lat=round(c["at"][1], 4), prominence=round(max(1, min(99, 20 * math.log10(max(top, 1) / 300)))),
                     pops=[[show(y), *c["pops"][y]] for y in run])
            if c["other"]:
                e["other"] = c["other"]
            if c["sure"] > 1:
                e["placeUnsure"] = c["sure"]
            if from_hist(e["endYear"]) >= from_hist(e["startYear"]):
                out.append(e)
    note["cities"], note["stretches shown"] = len(cities), len(out)
    (ROOT / "public/data/cities.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    (WORK / "cities.json").write_text(json.dumps(dict(note=note, differ=differ)))
    print(dict(note), "| lists differ by half or more:", len(differ), differ[:8])


if __name__ == "__main__":
    main()
