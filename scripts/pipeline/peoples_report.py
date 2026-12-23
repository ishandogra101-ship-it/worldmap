"""Writes docs/peoples-report.md: what fills the land no state is recorded on.

Land is measured on the files the browser gets, by asking the same questions a
click does at points spread evenly over the globe.
"""
import collections, functools, json, multiprocessing, os
import numpy as np
import shapely
import shapely.geometry
from common import ROOT, SRC, WORK, from_hist, show

DATA = ROOT / "public/data"
YEARS = [-3000, -2000, -1000, -500, 1, 300, 600, 900, 1100, 1300, 1450, 1491, 1492, 1525, 1600, 1700, 1800, 1850, 1914, 2020]
POINTS = 700_000        # over the whole globe; about 190,000 fall on land, one per 700 km2
NEAR = 50               # km a dated site is counted for


def globe(n):
    i = np.arange(n) + 0.5
    return np.column_stack([(180 * (1 + 5 ** 0.5) * i) % 360 - 180, np.degrees(np.arcsin(1 - 2 * i / n))])


def ball(xy):
    lon, lat = np.radians(np.asarray(xy, float)).T
    return np.column_stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])


@functools.lru_cache(3)
def topo(file):
    t = json.loads((DATA / file).read_text())
    if "transform" in t:
        k, d = np.array(t["transform"]["scale"]), np.array(t["transform"]["translate"])
        t["arcs"] = [np.cumsum(np.array(a), axis=0) * k + d for a in t["arcs"]]
    return t


def shapes(file, layer, year):
    t = topo(file)
    arc = lambda i: t["arcs"][i] if i >= 0 else np.asarray(t["arcs"][~i])[::-1]
    ring = lambda r: np.concatenate([arc(i) for i in r])
    out = []
    for g in t["objects"][layer]["geometries"]:
        p = g["properties"]
        if p["FROM"] <= year <= p["TO"] and g.get("arcs"):
            polys = g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]
            made = [shapely.Polygon(ring(q[0]), [ring(h) for h in q[1:]]) for q in polys if len(ring(q[0])) > 3]
            out.append((p, shapely.make_valid(shapely.MultiPolygon(made))))
    return out


def land_points():
    keep = WORK / "land_points.npy"
    if keep.exists() and len(got := np.load(keep)) and keep.stat().st_mtime > (SRC / "ne/land.geojson").stat().st_mtime:
        return got
    xy = globe(POINTS)
    xy = xy[xy[:, 1] > -60]
    on = np.zeros(len(xy), bool)
    for f in json.loads((SRC / "ne/land.geojson").read_text())["features"]:
        for g in shapely.get_parts(shapely.geometry.shape(f["geometry"])):
            x0, y0, x1, y1 = g.bounds
            # long rings are cut into strips, so no point is tested against a whole continent
            for x in np.arange(x0, x1, 10):
                box = np.flatnonzero((xy[:, 0] >= x) & (xy[:, 0] < x + 10) & (xy[:, 1] >= y0) & (xy[:, 1] <= y1))
                if len(box):
                    c = shapely.clip_by_rect(g, x, y0 - 1, x + 10, y1 + 1)
                    shapely.prepare(c)
                    on[box] |= shapely.contains_xy(c, xy[box])
    np.save(keep, xy[on])
    return xy[on]


def part(kind, year):
    return next((p["file"] for p in json.loads((DATA / kind / "index.json").read_text()) if p["from"] <= year <= p["to"]), None)


def measure(year):
    from scipy.spatial import cKDTree
    xy = np.load(WORK / "land_points.npy")
    pts, got = shapely.points(xy), {}

    def under(gs):
        on = np.zeros(len(xy), bool)
        if gs:
            on[np.unique(shapely.STRtree(gs).query(pts, predicate="intersects")[0])] = True
        return on
    border = next((r["file"] for r in reversed(json.loads((DATA / "borders/manifest.json").read_text())) if r["year"] <= year), None)
    file, y = border.split("#")
    got["states"] = under([g for _, g in shapes(file, "b", int(y))])
    f = part("peoples", year)
    folk = shapes(f, "p", year) if f else []
    got["named"] = under([g for p, g in folk if p["K"] != "broad"])
    got["broad"] = under([g for p, g in folk if p["K"] == "broad"])
    f = part("sites", year)
    dots = [s for s in json.loads((DATA / f).read_text()) if any(a <= year <= b for a, b, _ in s[7])] if f else []
    got["sites"] = np.zeros(len(xy), bool)
    if dots:
        d, _ = cKDTree(ball([s[:2] for s in dots])).query(ball(xy), distance_upper_bound=NEAR / 6371)
        got["sites"] = np.isfinite(d)
    a = got["states"]
    b = a | got["named"]
    c = b | got["broad"]
    return year, [a.mean(), (b & ~a).mean(), (c & ~b).mean(), (got["sites"] & ~c).mean(), (~(c | got["sites"])).mean()], len({p["N"] for p, _ in folk if p["K"] != "broad"}), len(dots)


def main():
    land_points()
    with multiprocessing.get_context("fork").Pool(os.cpu_count()) as pool:
        rows = pool.map(measure, YEARS, chunksize=1)
    out = ["# Peoples, dated sites and cities", "", "Written by `scripts/pipeline/peoples_report.py` after each run.", "",
           "## Land with something on it", "",
           "Antarctica is left out. Each piece of land is counted once, for the first column it fits.",
           f"A dated site counts for the land within {NEAR} km of it.", "",
           "| Year | State | Named people | Wide label only | Dated site only | Blank | All but blank |", "|---|---|---|---|---|---|---|"]
    for y, v, _, _ in rows:
        out.append(f"| {f'{-y} BC' if y < 0 else y} | " + " | ".join(f"{x:.0%}" for x in v) + f" | {1 - v[-1]:.0%} |")
    out += ["", "A wide label is a way of life or a large group, such as \"Siberians\". It is not one nation, so it has its own column.", ""]

    note = json.loads((WORK / "peoples_note.json").read_text())
    good = ("people", "culture", "land", "broad", "dated by OpenHistoricalMap")
    found = sum(len(v) for v in note.values())
    out += ["## Peoples", "", f"{found:,} outlines on 41 maps, and a few from OpenHistoricalMap and Cliopatria. {sum(len(note.get(k, [])) for k in good):,} are shown.", "",
            "| Shown as | Outlines |", "|---|---|"]
    out += [f"| {dict(people='a named people', culture='an archaeological culture', land='a state or land dated by Wikidata', broad='a wide label', ).get(k, k)} | {len(note.get(k, [])):,} |" for k in good]
    out += ["", "| Refused because | Outlines | For example |", "|---|---|---|"]
    for k, v in sorted(note.items(), key=lambda kv: -len(kv[1])):
        if k not in good:
            names = [n for n, _ in collections.Counter(r[1] for r in v if r[1]).most_common(6)]
            out.append(f"| {k} | {len(v):,} | {', '.join(names)} |")
    shown = [r for k in good[:3] for r in note.get(k, [])]
    alone = {r[1] for r in shown if not r[3]}
    out += ["", f"{len({r[1] for r in shown}):,} different names are shown. {len(alone):,} of them could not be matched to Wikipedia or Wikidata. Their panels say so."]
    kind = lambda why: sorted({r[1] for r in note.get(why, [])})
    for why in ("Wikidata says it began later", "Wikidata says it had ended", "a present-day reservation or organisation"):
        if kind(why):
            out += ["", f"### Refused: {why}", "", ", ".join(kind(why)) + "."]

    s = json.loads((WORK / "sites.json").read_text())["why"]
    out += ["", "## Dated sites", "", f"{s['samples']:,} radiocarbon samples. {s['used']:,} are used, at {s['places shown']:,} places. {s['of them blurred']:,} of those places are approximate, because the source hides where they are.", "",
            "| Not used because | Samples |", "|---|---|"]
    out += [f"| {k} | {n:,} |" for k, n in sorted(s.items(), key=lambda kv: -kv[1]) if k not in ("samples", "used", "places shown", "of them blurred")]
    out += ["", "The source has no samples at all from New Zealand, Madagascar, Indonesia or the Pacific islands other than Easter Island."]

    c = json.loads((WORK / "cities.json").read_text())
    out += ["", "## Cities", "", f"{c['note']['cities']:,} cities, from {c['note']['rows']:,} rows in two lists. {c['note']['same city in both lists']} rows are the same city in both lists.",
            f"The two lists differ by half or more on {len(c['differ'])} populations. Chandler's figure is shown. The widest:", "", "| City | Year | Chandler | Modelski |", "|---|---|---|---|"]
    out += [f"| {n} | {f'{-y} BC' if y < 0 else y} | {a:,} | {b:,} |" for n, y, a, b in sorted(c["differ"], key=lambda r: -max(r[2] / r[3], r[3] / r[2]))[:20]]
    (ROOT / "docs/peoples-report.md").write_text("\n".join(out) + "\n")
    print("\n".join(out[8:60]))


if __name__ == "__main__":
    main()
