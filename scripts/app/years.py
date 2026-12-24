"""Bakes the maps that the globe blends between while time moves.

  .cache/venv/bin/python -I scripts/app/years.py <Natural Earth files> <out: public/data/look>

years.json   the prepared years, and which state each number in a picture stands for
years-N.bin  the pictures of every fourth year. Each file starts with the length of its own list of contents.

Every year has three pictures, 1024 by 512:
  near   how far a spot is from the nearest border, in pixels of a world 4096 wide, times eight
  who    the number of the state that holds it, 0 for nobody
  soft   red: how rough the nearest border is. green: how much of the spot is the homeland of a people

They are only for the moment in which the dial moves. At rest the app draws the true borders of the year itself.
"""
import json
import sys
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from world import H, W, away, fill, land, px, unwrap  # noqa: E402

DATA = Path(__file__).resolve().parents[2] / "public/data"
YEARS = [y or 1 for y in [*range(-3000, -1000, 100), *range(-1000, 1000, 50), *range(1000, 1800, 25), *range(1800, 2020, 10), 2024]]
MOST = 250                                   # a number has to fit in one byte
rows = json.loads((DATA / "borders/manifest.json").read_text())
parts = json.loads((DATA / "peoples/index.json").read_text())
LAND = None


def shapes(t, layer, year):
    """What a topology file holds for one year: its properties, and its rings or lines."""
    (sx, sy), (tx, ty) = t["transform"]["scale"], t["transform"]["translate"]
    arcs = t.setdefault("read", {})

    def arc(i):
        k = i if i >= 0 else ~i
        if k not in arcs:
            arcs[k] = np.cumsum(np.array(t["arcs"][k], float), 0) * [sx, sy] + [tx, ty]
        return arcs[k] if i >= 0 else arcs[k][::-1]
    line = lambda r: np.concatenate([arc(i)[(k > 0):] for k, i in enumerate(r)])
    for g in t["objects"].get(layer, {"geometries": []})["geometries"]:
        p = g.get("properties", {})
        if not p["FROM"] <= year <= p["TO"]:
            continue
        todo = g["geometries"] if g["type"] == "GeometryCollection" else [g]
        for q in todo:
            a = q.get("arcs")
            if q["type"] == "Polygon": yield p, [[line(r) for r in a]]
            elif q["type"] == "MultiPolygon": yield p, [[line(r) for r in s] for s in a]
            elif q["type"] == "LineString": yield p, [line(a)]
            elif q["type"] == "MultiLineString": yield p, [line(r) for r in a]


def start(src):
    global LAND
    cv2.setNumThreads(1)
    LAND = land(src)


def pack(ext, a, *how):
    return cv2.imencode(ext, a, list(how))[1].tobytes()


def bake(k):
    year = YEARS[k]
    t = json.loads((DATA / [r for r in rows if r["year"] <= year][-1]["file"].split("#")[0]).read_text())
    held = {}
    for p, s in shapes(t, "b", year):
        held.setdefault((p.get("SUBJECTO") or p.get("NAME") or "").strip(), []).extend(s)
    held.pop("", None)
    size = lambda s: sum(abs(np.sum(r[0][:-1, 0] * r[0][1:, 1] - r[0][1:, 0] * r[0][:-1, 1])) / 2 * np.cos(np.radians(r[0][:, 1].mean())) for r in s)
    names = sorted(held, key=lambda n: -size(held[n]))[:MOST]
    im = np.zeros((H, W), np.uint8)
    for i, n in enumerate(names):
        fill(im, held[n], i + 1)
    # splinters between neighbours belong to nobody only by accident, and the sea near a shore goes with that shore, so that colour reaches the coast
    gap = ((im == 0) & (LAND > 0)).astype(np.uint8)
    count, mark, stats, _ = cv2.connectedComponentsWithStats(gap, connectivity=4)
    beside = cv2.dilate((im > 0).astype(np.uint8), np.ones((3, 3), np.uint8))
    touch = np.zeros(count, bool); touch[np.unique(mark[beside > 0])] = True
    small = (stats[:, 4] < 90) & touch; small[0] = False
    far, near = cv2.distanceTransformWithLabels((im == 0).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    own = np.zeros(near.max() + 1, np.uint8); own[near[im > 0]] = im[im > 0]
    im = np.where(small[mark], own[near], im)
    # blank land keeps its own shore
    _, whose = cv2.distanceTransformWithLabels((LAND == 0).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    shore = np.zeros(whose.max() + 1, np.uint8); shore[whose[LAND > 0]] = im[LAND > 0]
    out = (LAND == 0) & (away(LAND == 1) < 14)
    im = np.where(LAND > 0, im, np.where(out, shore[whose], 0)).astype(np.uint8)
    # the seam between two pixels, on a grid twice as fine, so that a straight border has one even width
    e = np.zeros((2 * H, 2 * W), np.uint8)
    solid = LAND | out
    h = ((im[:, 1:] != im[:, :-1]) & (solid[:, 1:] & solid[:, :-1] > 0)).astype(np.uint8)
    v = ((im[1:] != im[:-1]) & (solid[1:] & solid[:-1] > 0)).astype(np.uint8)
    for a in (0, 1):
        e[a::2, 2::2] |= h; e[a::2, 1:-1:2] |= h
        e[2::2, a::2] |= v; e[1:-1:2, a::2] |= v
    d = np.clip(cv2.GaussianBlur(away(e > 0).astype(np.float32) * 4, (0, 0), 2.6) - 2, 0, 255)
    # rough where the nearest line on the map is one that no source draws exactly
    lines = [np.zeros((512, 1024), np.uint8), np.zeros((512, 1024), np.uint8)]
    for p, s in shapes(t, "l", year):
        for r in s:
            cv2.polylines(lines[1 if p.get("D") == 1 else 0], [px(unwrap(r), 1024, 512)], False, 1, 1, cv2.LINE_8, 4)
    far = [cv2.distanceTransform((1 - a), cv2.DIST_L2, 5) if a.any() else np.full((512, 1024), 999, np.float32) for a in lines]
    rough = cv2.GaussianBlur(np.clip(.5 + (far[1] - far[0]) / 3, 0, 1).astype(np.float32), (0, 0), 1.2)
    folk = np.zeros((H // 2, W // 2), np.uint8)
    file = next((p["file"] for p in parts if p["from"] <= year <= p["to"]), None)
    if file:
        for _, s in shapes(json.loads((DATA / file).read_text()), "p", year):
            fill(folk, s, 1)
    folk = cv2.GaussianBlur(cv2.resize(folk.astype(np.float32), (1024, 512), interpolation=cv2.INTER_AREA), (0, 0), 1.0)
    little = lambda a, how: cv2.resize(a, (1024, 512), interpolation=how)
    return k, names, [
        pack(".webp", little(d, cv2.INTER_AREA).astype(np.uint8), cv2.IMWRITE_WEBP_QUALITY, 90),
        pack(".png", little(im, cv2.INTER_NEAREST), cv2.IMWRITE_PNG_COMPRESSION, 9),
        pack(".webp", cv2.resize(np.dstack([rough * 0, folk * 255, rough * 255]).astype(np.uint8), (512, 256), interpolation=cv2.INTER_AREA), cv2.IMWRITE_WEBP_QUALITY, 80),
    ]


if __name__ == "__main__":
    src, out = sys.argv[1], Path(sys.argv[2])
    with Pool(4, start, (src,)) as pool:
        got = sorted(pool.imap_unordered(bake, range(len(YEARS))), key=lambda r: r[0])
    names = sorted({n for _, l, _ in got for n in l})
    where = {n: i for i, n in enumerate(names)}
    (out / "years.json").write_text(json.dumps({"years": YEARS, "names": names, "who": [[where[n] for n in l] for _, l, _ in got]}, ensure_ascii=False, separators=(",", ":")))
    for f in range(4):
        mine = got[f::4]
        head = json.dumps([[k, *map(len, b)] for k, _, b in mine]).encode()
        (out / f"years-{f}.bin").write_bytes(len(head).to_bytes(4, "little") + head + b"".join(x for _, _, b in mine for x in b))
    print(len(got), "years,", len(names), "states,", sum(f.stat().st_size for f in out.glob("years*")) // 1024, "KB")
