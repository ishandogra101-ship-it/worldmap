"""Radiocarbon-dated sites: where the ground itself says people were, and when.

A laboratory gives a radiocarbon age, not a year. Each age is turned into a range
of years with the standard curves: IntCal20 north of the equator, SHCal20 south.
The range written out is the one the true year falls in with 95% certainty.
"""
import collections, csv, json, re, shutil
import numpy as np
from common import LAST, ROOT, SRC, WORK, from_hist, show

OUT = ROOT / "public/data/sites"
CUTS = [-3000, -2000, -1000, -500, 1, 400, 700, 900, 1100, 1300, 1500, 1700, LAST + 1]
OLDEST = 7000    # years before 1950 the calibration looks back over; the map starts 4,950 before
WIDE = 500       # a range wider than this says too little about any one year
# Sea creatures take up old carbon, by an amount that differs from coast to coast. Without the local figure the year would be wrong.
SEA = re.compile(r"shell|marin|coquill|whale|baleine|walrus|morse|\bseal\b|phoque|fish|poisson|coral|mollus|oyster|mussel|limpet|otolith|dolphin|porpoise|sea ?lion|otter", re.I)
LAND_SHELL = re.compile(r"nut ?shell|egg ?shell|seed ?shell|hazel|walnut", re.I)


def curve(name):
    rows = [l.split(",") for l in (SRC / f"sites/{name}.14c").read_text().splitlines() if l[:1].isdigit()]
    a = np.array([[float(x) for x in r[:3]] for r in rows])[::-1]
    t = np.arange(0, OLDEST + 1)
    return np.interp(t, a[:, 0], a[:, 1]), np.interp(t, a[:, 0], a[:, 2])


def ranges(ages, errors, mu, sig):
    """Earliest and latest year (astronomer's count) of the 95% range, and whether it runs off the old end."""
    lo, hi = np.empty(len(ages), int), np.empty(len(ages), int)
    for i in range(0, len(ages), 400):
        a, e = ages[i:i + 400, None], errors[i:i + 400, None]
        v = e ** 2 + sig ** 2
        p = np.exp(-(a - mu) ** 2 / (2 * v)) / np.sqrt(v)
        c = np.cumsum(p, axis=1)
        c /= c[:, -1:]
        lo[i:i + 400] = 1950 - (c < 0.975).sum(1)
        hi[i:i + 400] = 1950 - (c < 0.025).sum(1)
    return lo, hi


def clean(s):
    s = re.sub(r"\s+", " ", (s or "").strip())
    return "" if "�" in s or "Ã" in s or s.lower() in ("na", "n/a", "unknown", ".", "-") else s


def main():
    rows = list(csv.DictReader(open(SRC / "sites/p3k14c.csv", encoding="utf-8", errors="replace")))
    why = collections.Counter(samples=len(rows))
    use = []
    for r in rows:
        try:
            age, err, x, y = float(r["Age"]), float(r["Error"]), float(r["Long"]), float(r["Lat"])
        except ValueError:
            why["no location or no age given"] += 1
            continue
        stuff = f"{r['Material']} {r['Taxa']}"
        if r["LocAccuracy"] == "0":
            why["the source only knows the country"] += 1
        elif not (-180 <= x <= 180 and -90 <= y <= 90) or (abs(x) < 0.01 and abs(y) < 0.01):
            why["impossible location"] += 1
        elif err <= 0 or age < 0:
            why["no usable error, or a modern sample"] += 1
        elif SEA.search(stuff) and not LAND_SHELL.search(stuff):
            why["shell or sea animal: needs a local correction the source does not give"] += 1
        else:
            use.append((r, age, err, x, y))
    old = [u for u in use if u[1] > 5600]
    why["older than the map"] += len(old)
    use = [u for u in use if u[1] <= 5600]
    ages, errs = np.array([u[1] for u in use]), np.array([u[2] for u in use])
    south = np.array([u[4] < 0 for u in use])
    lo, hi = np.empty(len(use), int), np.empty(len(use), int)
    for mask, name in ((~south, "intcal20"), (south, "shcal20")):
        lo[mask], hi[mask] = ranges(ages[mask], errs[mask], *curve(name))

    # every dated sample counts towards the first sign of people, however wide its range
    first = [(x, y, 1950 - 5600 - 1, int(r["LocAccuracy"])) for r, _, _, x, y in old]
    start = from_hist(-3000)
    places = collections.defaultdict(list)
    for (r, age, err, x, y), a, b in zip(use, lo.tolist(), hi.tolist()):
        if b < start:
            why["older than the map"] += 1
            first.append((x, y, a, int(r["LocAccuracy"])))
            continue
        if b - a > WIDE:
            why[f"95% range wider than {WIDE} years"] += 1
            continue
        first.append((x, y, a, int(r["LocAccuracy"])))
        why["used"] += 1
        blurred = r["LocAccuracy"] == "1"
        name = clean(r["SiteName"]) or clean(r["SiteID"])
        # blurred samples were all moved to the middle of their county or province, so they are one spot, not one site
        places[(round(x, 4), round(y, 4), "" if blurred else name, blurred)].append((max(a, start), min(b, LAST), r["LabID"], name, r["Country"], r["Source"]))

    out = []
    for (x, y, name, blurred), ss in places.items():
        spans = []
        for a, b, *_ in sorted(ss):
            if spans and a <= spans[-1][1] + 1:
                spans[-1][1] = max(spans[-1][1], b)
                spans[-1][2] += 1
            else:
                spans.append([a, b, 1])
        names = {s[3] for s in ss if s[3]}
        out.append(dict(x=x, y=y, name=name, blurred=blurred, sites=len(names), country=ss[0][4], lab=sorted(ss)[0][2], spans=spans))
    why["places shown"] = len(out)
    why["of them blurred"] = sum(o["blurred"] for o in out)

    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    index = []
    for a, z in zip(CUTS, CUTS[1:]):
        a, z = from_hist(a), from_hist(z) - 1
        pts = []
        for o in out:
            sp = [[show(s), show(e), n] for s, e, n in o["spans"] if s <= z and e >= a]
            if sp:
                pts.append([o["x"], o["y"], int(o["blurred"]), o["name"], o["country"], o["sites"], o["lab"], sp])
        f = f"sites_{len(index):02d}.json"
        (OUT / f).write_text(json.dumps(pts, ensure_ascii=False, separators=(",", ":")))
        index.append(dict(from_=show(a), to=show(z), file=f"sites/{f}"))
        print(f, show(a), show(z), len(pts), (OUT / f).stat().st_size // 1000, "KB")
    (OUT / "index.json").write_text(json.dumps([{"from": i["from_"], "to": i["to"], "file": i["file"]} for i in index]))
    (WORK / "sites.json").write_text(json.dumps(dict(why=why, places=[[o["x"], o["y"], int(o["blurred"]), o["spans"]] for o in out], first=first)))
    for k, n in why.items():
        print(f"{n:7d} {k}")


if __name__ == "__main__":
    main()
