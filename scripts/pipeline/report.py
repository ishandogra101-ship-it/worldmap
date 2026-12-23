"""Writes docs/borders-report.md: what the border run did, in plain words."""
import collections, json
import numpy as np
import shapely
from common import ROOT, SRC, WORK, km2, show

YEARS = [-3000, -2000, -1000, -500, 1, 500, 1000, 1200, 1300, 1492, 1600, 1700, 1800, 1850, 1885, 1886, 1900, 1914, 1950, 2020]


def when(y):
    y = show(y)
    return f"{-y} BC" if y < 0 else str(y)


def main():
    d = json.loads((WORK / "decisions.json").read_text())
    ext = json.loads((ROOT / "public/data/extent.json").read_text())["parts"]
    land = []
    for n in ("land", "minor_islands"):
        land += [shapely.geometry.shape(f["geometry"]) for f in json.loads((SRC / f"ne/{n}.geojson").read_text())["features"]]
    ps = shapely.get_parts(np.array(land, dtype=object))
    total = sum(km2(p) for p in ps if p.bounds[3] > -60)

    out = ["# Border report", "", "Written by `scripts/pipeline/report.py` after each run.", "",
           "## Land with a state on it", "", "Antarctica is left out. Blank land is land none of the three sources gives to a state that year.", "",
           "| Year | Land covered | States |", "|---|---|---|"]
    for y in YEARS:
        spans = [(n, s) for n, ss in ext.items() for s in ss if s[0] <= y <= s[1]]
        out.append(f"| {-y if y < 0 else y}{' BC' if y < 0 else ''} | {sum(s[2] for _, s in spans) / total:.0%} | {len({n for n, _ in spans})} |")

    n = lambda k: d[k] if isinstance(d.get(k), int) else len(d.get(k, []))
    out += ["", "## Dates checked against Wikidata", "",
            f"- {n('start agrees') + n('end agrees')} start and end dates already agreed.",
            f"- {n('start moved to the recorded year') + n('end moved to the recorded year')} were ten years apart or less, and were moved to Wikidata's year.",
            f"- {n('no single recorded year')} could not be checked: Wikidata gives no date, or several.",
            f"- {n('disagree')} were further apart than that. They were left as the border source has them. The 40 widest gaps after 500 BC:", "",
            "| State | | Border source | Wikidata |", "|---|---|---|---|"]
    wide = sorted((r for r in d["disagree"] if r[2] > -500 and r[3] > -500), key=lambda r: -abs(r[2] - r[3]))[:40]
    out += [f"| {a} | {b} | {when(c)} | {when(e)} |" for a, b, c, e in wide]

    over = d.get("Cliopatria overruled on an end by the other two", [])
    if over:
        out += ["", f"{len(over)} states ended when both Wikidata and OpenHistoricalMap say so, although Cliopatria drew them for longer:", ""]
        out += [f"- {a}: ended {when(e)}, drawn until {when(c)}." for a, c, e in over]

    names = collections.OrderedDict()
    for k in ("name refused: out of its dates", "name refused: it belongs to another country", "name refused: one label for several countries"):
        for r in d.get(k, []):
            names.setdefault((k.split(": ")[1], r[0], r[2]), []).append(r[1])
    out += ["", "## Names from 1886 on", "",
            "CShapes uses one name for a country for all time. The name of the day comes from Cliopatria or OpenHistoricalMap, if its dates fit.",
            f"{len(names)} names were refused. For example:", ""]
    shown = collections.Counter()
    for (why, c, n_), ys in names.items():
        if shown[why] < 8:
            shown[why] += 1
            out.append(f"- \"{n_}\" for {c} from {ys[0]}: {why}.")
    out += ["", "## OpenHistoricalMap shapes not used", ""]
    why = collections.Counter(r[-1] for r in d["refused"]) + collections.Counter(r[-1] for r in d["OpenHistoricalMap shapes that could not be used"])
    out += [f"- {c}: {w}." for w, c in why.most_common()]
    out += [f"- {n('claim only, not shown')}: drawn as one country's land, but Cliopatria shows that country did not hold most of it. These are claims, not control.",
            f"- {n('trimmed to what Cliopatria records as held')} more were kept but trimmed to the part Cliopatria records as held.",
            "", "Largest claims left out:", "", "| Shape | Years | km² | Share Cliopatria confirms |", "|---|---|---|---|"]
    seen = set()
    for a, f, t, k, h in sorted(d["claim only, not shown"], key=lambda r: -r[3]):
        if a not in seen and len(seen) < 25:
            seen.add(a)
            out.append(f"| {a} | {when(f)} to {when(min(t, 1885))} | {round(k):,} | {h:.0%} |")

    p = WORK / "old_fixes.json"
    if p.exists():
        rows = json.loads(p.read_text())
        c = collections.Counter(r[4] for r in rows)
        out += ["", "## The old list of hand corrections", "",
                f"`facts/border-fixes.json` held {len(rows)} corrections. The new map was asked the same question for each one.",
                f"{c['yes']} are now right without it. {len(rows) - c['yes']} differ:", "",
                "| Old entry | Years | What the new map says | Old reason |", "|---|---|---|---|"]
        out += [f"| {w} | {a} to {b} | {s} | {y} |" for k, w, a, b, g, s, y in rows if g != "yes"]
    (ROOT / "docs/borders-report.md").write_text("\n".join(out) + "\n")
    print("\n".join(out[8:30]))


if __name__ == "__main__":
    main()
