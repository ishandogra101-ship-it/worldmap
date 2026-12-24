"""Cuts the borders into small squares, so "What was here?" can read one place through all of time.

  .cache/venv/bin/python scripts/app/here.py

For every 10 by 10 degree square of land it writes
  public/data/here/{x}_{y}.json         states and present-day towns
  public/data/here-peoples/{x}_{y}.json homelands of peoples, kept apart because their source is GPL-3.0
A shape that stays the same over many years is written once. Nothing about the borders is changed.

States file: {n: [[name, state it answers to, Wikipedia page], ...], s: [[index in n, from, to, rings], ...], t: [[town, region, longitude, latitude], ...]}
Rings are whole numbers in hundredths of a degree from the square's corner, each point as a step from the last.
"""
import json
import shutil
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).parent))
from colours import arcs_to_geoms  # noqa: E402

DATA = Path(__file__).resolve().parents[2] / "public/data"
SIZE = 10


def clip(g, box):
    try:
        return shapely.clip_by_rect(g, *box)
    except shapely.errors.GEOSException:
        return shapely.intersection(g, shapely.box(*box))


def cut(job):
    file, layer = job
    out = []
    for p, g in arcs_to_geoms(json.loads(Path(file).read_text()), layer):
        if layer == "b":
            who = (p["NAME"], p.get("SUBJECTO") or p["NAME"], p.get("WP") or "")
        else:
            who = (p["N"], p.get("K") or "", p.get("WP") or "")
        x0, y0, x1, y1 = g.bounds
        for cx in range(int(np.floor(x0 / SIZE)), int(np.floor(x1 / SIZE)) + 1):
            for cy in range(int(np.floor(y0 / SIZE)), int(np.floor(y1 / SIZE)) + 1):
                c = clip(g, (cx * SIZE, cy * SIZE, (cx + 1) * SIZE, (cy + 1) * SIZE))
                if c.is_empty or c.area < 1e-4:
                    continue
                out.append(((cx, cy), who, p["FROM"], p["TO"], shapely.to_wkb(shapely.make_valid(c))))
    return out


def polygons(g):
    return [x for x in shapely.get_parts(g) if x.geom_type == "Polygon" and x.area > 1e-4]


def rings(g, cx, cy):
    out = []
    for poly in polygons(shapely.simplify(g, .012)):
        rs = []
        for r in [poly.exterior, *poly.interiors]:
            q = np.rint((shapely.get_coordinates(r)[:-1] - (cx * SIZE, cy * SIZE)) * 100).astype(int)
            q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]
            if len(q) > 2:
                rs.append(np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist())
        if rs:
            out.append(rs)
    return out


def square(job):
    """One square: joins the years in which a state's shape here did not really change."""
    (cx, cy), rows = job
    by = defaultdict(list)
    for who, a, b, w in rows:
        by[who].append((a, b, shapely.from_wkb(w)))
    names, shapes = [], []
    for who, list_ in sorted(by.items()):
        done = []
        for a, b, g in sorted(list_, key=lambda r: r[:2]):
            for d in done:
                if a <= d[1] + 1 and b >= d[0] - 1 and shapely.area(shapely.symmetric_difference(d[2], g)) < .004 + .004 * g.area:
                    d[0], d[1] = min(a, d[0]), max(b, d[1])
                    break
            else:
                done.append([a, b, g])
        put = [[len(names), a, b, r] for a, b, g in done if (r := rings(g, cx, cy))]
        if put:
            names.append(list(who))
            shapes += put
    return (cx, cy), {"n": names, "s": sorted(shapes, key=lambda s: s[1])}


def towns():
    """The biggest present-day towns of each square, so a clicked spot can be called "near Lyon"."""
    out = defaultdict(dict)
    for f in (DATA / "search/towns").glob("*.json"):
        for name, region, lat, lng, people, *_ in json.loads(f.read_text()):
            out[int(lng // SIZE), int(lat // SIZE)][name, lng, lat] = (people, region)
    return {c: [[n, r, x, y] for (n, x, y), (p, r) in sorted(d.items(), key=lambda t: -t[1][0])[:160]] for c, d in out.items()}


def main():
    near = towns()
    jobs = {"here": [(str(f), "b") for f in sorted((DATA / "borders").glob("era_??.json"))],
            "here-peoples": [(str(f), "p") for f in sorted((DATA / "peoples").glob("peoples_*.json"))]}
    with ProcessPoolExecutor(4) as pool:
        for folder, list_ in jobs.items():
            cells = defaultdict(list)
            for part in pool.map(cut, list_):
                for cell, *row in part:
                    cells[cell].append(row)
            to = DATA / folder
            shutil.rmtree(to, ignore_errors=True)
            to.mkdir()
            size = []
            for (cx, cy), d in pool.map(square, cells.items(), chunksize=4):
                if folder == "here":
                    d["t"] = near.get((cx, cy), [])
                f = to / f"{cx}_{cy}.json"
                f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
                size.append(f.stat().st_size)
            print(folder, len(size), "files", sum(size) // 1024, "KB, largest", max(size) // 1024, "KB")


if __name__ == "__main__":
    main()
