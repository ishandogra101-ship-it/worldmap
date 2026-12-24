"""Finds the biggest change on the map in each year, for the lines shown while history plays.

  .cache/venv/bin/python scripts/app/shifts.py

Writes public/data/shifts.json: [[year, what, who, from whom, thousand km2, longitude, latitude], ...]
  what  "falls"   the second state is gone and the first has most of its land
        "after"   the first stands where the second stood, with much the same land
        "new"     the first was not on the map the year before, and has land the second had
        "takes"   the first has land the second had
It only compares two years of our own map. Changes between two border sources are left out,
because there the drawing may change and not the world.
"""
import json
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).parent))
from colours import arcs_to_geoms  # noqa: E402

DATA = Path(__file__).resolve().parents[2] / "public/data"
LEAST = 60  # thousand km2
SWITCH = {1886}  # the year the main source changes
R2 = 6371.0 ** 2 / 1000


def flat(c):
    """Every area comes out right on this projection."""
    return np.column_stack([np.radians(c[:, 0]), np.sin(np.radians(c[:, 1]))])


def load(f):
    return [(p["NAME"], p.get("SUBJECTO") or p["NAME"], p["FROM"], p["TO"], set(p.get("S") or ""), shapely.to_wkb(shapely.make_valid(shapely.transform(g, flat))))
            for p, g in arcs_to_geoms(json.loads(f.read_text()), "b")]


ROWS = []
SAME = [{*o["names"], *(n for _, n in o["from"])} for o in json.loads((DATA.parents[1] / "facts/owner-names.json").read_text())["owners"].values()]


def before(y):
    return y - 1 if y != 1 else -1


def look(y):
    on = lambda r, t: r[2] <= t <= r[3]
    old = [r for r in ROWS if on(r, before(y))]
    new = [r for r in ROWS if on(r, y)]
    fresh = [r for r in new if r[2] == y]
    was, now = defaultdict(float), defaultdict(float)
    for r in old:
        was[r[1]] += r[5].area * R2
    for r in new:
        now[r[1]] += r[5].area * R2
    if not old or not fresh:
        return []
    tree = shapely.STRtree([r[5] for r in old])
    got, where = defaultdict(float), {}
    for r in fresh:
        for k in tree.query(r[5], predicate="intersects"):
            o = old[k]
            if o[1] == r[1] or not (o[4] & r[4]):
                continue
            if r[0] != r[1] and any({r[1], o[1]} <= f for f in SAME):  # a colony whose owner took a new name
                continue
            both = shapely.intersection(r[5], o[5])
            a = both.area * R2
            if a < 5:
                continue
            key = (r[1], o[1])
            got[key] += a
            if a >= where.get(key, (0,))[0]:
                c = both.representative_point()
                where[key] = (a, float(np.degrees(c.x)), float(np.degrees(np.arcsin(c.y))))
    out = []
    for (w, l), a in got.items():
        if a < LEAST or w[0].islower() or l[0].islower():
            continue
        if now.get(l, 0) < .05 * was[l] and a > .55 * was[l]:
            what = "after" if was.get(w, 0) < .05 * now[w] and a > .6 * now[w] else "falls"
        elif was.get(w, 0) < .05 * now[w]:
            what = "new"
        else:
            what = "takes"
        out.append([y, what, w, l, round(a), round(where[w, l][1], 1), round(where[w, l][2], 1)])
    out.sort(key=lambda r: -r[4])
    return out[:3]


def main():
    global ROWS
    with ProcessPoolExecutor(4) as pool:
        parts = list(pool.map(load, sorted((DATA / "borders").glob("era_??.json"))))
    seen = set()  # a shape that lasts through several files is in every one of them
    for part in parts:
        ROWS += [(*r[:5], shapely.from_wkb(r[5])) for r in part if r[:4] not in seen]
        seen |= {r[:4] for r in part}
    years = sorted({r[2] for r in ROWS} - SWITCH - {-3000})
    with ProcessPoolExecutor(4) as pool:  # after ROWS is filled, so every worker has it
        out = [r for part in pool.map(look, years, chunksize=8) for r in part]
    f = DATA / "shifts.json"
    f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(len(years), "years,", len(out), "changes,", f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
