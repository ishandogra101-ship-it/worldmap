"""Cuts the two sets of ground pictures that we keep ourselves.

  .cache/venv/bin/python -I scripts/app/ground.py <elevation tiles> <Natural Earth files> <out: public/ground>

sea/    the sea floor, zoom 0 to 5. The terrain the app loads as you zoom (Mapterhorn) covers land only.
hills/  the shape of the land, zoom 0 to 3, as see-through light and shadow. Shown until the real terrain
        has loaded, and kept if it never does.
water.json  rivers and lakes for the view from afar, and for when the detailed rivers do not load.

The heights are the "terrarium" tiles of the AWS Terrain Tiles at zoom 6, one file each, named 6_x_y.png.
At sea they are NOAA's ETOPO1. The coast, the rivers and the lakes are Natural Earth.
"""
import json
import struct
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import shapely
from PIL import Image
from shapely.geometry import mapping

TILES, SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
N = 16384                                  # 512-pixel tiles, zoom 0 to 5
COAST = "#143440"                          # the flat colour of the sea at the shore: SEA in src/map/mapStyle.ts


def heights():
    """The whole world in metres, half a metre fine."""
    h = np.zeros((N, N), np.float32)

    def one(xy):
        x, y = xy
        a = np.asarray(Image.open(TILES / f"6_{x}_{y}.png").convert("RGB")).astype(np.float32)
        h[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(one, [(x, y) for x in range(64) for y in range(64)]))
    return h


def shp(path):
    """The geometry of a shapefile, and its table."""
    b = path.with_suffix(".shp").read_bytes()
    i, out = 100, []
    while i < len(b):
        n = struct.unpack(">i", b[i + 4:i + 8])[0] * 2
        r = b[i + 8:i + 8 + n]; i += 8 + n
        if struct.unpack("<i", r[:4])[0] == 0:
            out.append([]); continue
        np_, nt = struct.unpack("<ii", r[36:44])
        parts = list(struct.unpack(f"<{np_}i", r[44:44 + 4 * np_])) + [nt]
        pts = np.frombuffer(r, "<f8", nt * 2, 44 + 4 * np_).reshape(-1, 2)
        out.append([pts[parts[k]:parts[k + 1]] for k in range(np_)])
    b = path.with_suffix(".dbf").read_bytes()
    cnt, head, size = struct.unpack("<IHH", b[4:12])
    cols, o = [], 32
    while b[o] != 13:
        cols.append((b[o:o + 11].split(b"\0")[0].decode(), b[o + 16])); o += 32
    table = []
    for r in range(cnt):
        p, row = head + r * size + 1, {}
        for c, w in cols:
            row[c.lower()] = b[p:p + w].decode("utf8", "replace").strip("\0 "); p += w
        table.append(row)
    return list(zip(out, table))


def light(h, z, top=0):
    """How much lighter (above 0) or darker (below) a slope is than flat ground, lit from the north-west."""
    n = h.shape[1]                             # the world is square; h may be a strip of it that starts at row top
    lat = np.arctan(np.sinh(np.pi * (1 - 2 * (np.arange(top, top + h.shape[0]) + .5) / n)))
    metres = 40075016.7 / n * np.cos(lat)[:, None].astype(np.float32)
    gy, gx = np.gradient(h)
    s = (gx + gy) / metres * z                 # rising to the south-east faces the light
    return (s / np.sqrt(1 + s * s)).astype(np.float32)


def ramp(v, stops):
    xs = [s[0] for s in stops]
    cs = np.array([[int(s[1][i:i + 2], 16) for i in (1, 3, 5)] for s in stops], np.float32)
    return np.dstack([np.interp(v, xs, cs[:, k]).astype(np.float32) for k in range(3)])


def cut(rgba, name, zooms, quality, alpha, multiplied=False):
    """multiplied: the colours are already times their opacity, so that shrinking does not smear dark into light."""
    total = 0
    for z in zooms:
        k = 2 ** z
        a = rgba if rgba.shape[0] == k * 512 else cv2.resize(rgba, (512 * k, 512 * k), interpolation=cv2.INTER_AREA)
        img = np.dstack([np.clip(a[..., :3] / np.maximum(a[..., 3:], 1) * 255, 0, 255), a[..., 3:]]).astype(np.uint8) if multiplied else a
        (OUT / name / str(z)).mkdir(parents=True, exist_ok=True)

        def one(xy, img=img, z=z):
            x, y = xy
            t = img[y * 512:(y + 1) * 512, x * 512:(x + 1) * 512]
            p = OUT / f"{name}/{z}/{x}-{y}.webp"
            Image.fromarray(t).save(p, quality=quality, alpha_quality=alpha, method=4)
            return p.stat().st_size
        with ThreadPoolExecutor(4) as pool:
            size = sum(pool.map(one, [(x, y) for x in range(k) for y in range(k)]))
        total += size
        print(name, "zoom", z, size // 1024, "KB", flush=True)
    print(name, "in all", total // 1024, "KB", flush=True)


def ground():
    h = heights()
    land = np.zeros((N, N), np.uint8)
    for parts, _ in shp(SRC / "land/ne_50m_land"):
        polys = []
        for p in parts:
            lat = np.clip(p[:, 1], -85.05, 85.05)
            y = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * N
            polys.append(np.stack([(p[:, 0] + 180) / 360 * N, y], 1).astype(np.int32))
        cv2.fillPoly(land, polys, 255)

    # the land: only the shapes, big ones first, for the view from afar
    half = cv2.resize(np.where(land > 0, h, 0).astype(np.float32), (4096, 4096), interpolation=cv2.INTER_AREA)
    s = .55 * light(half, 9) + .7 * light(cv2.GaussianBlur(half, (0, 0), 2.2), 16)
    dry = cv2.resize(land, (4096, 4096), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    a = np.clip(np.where(s > 0, s * 105, -s * 175), 0, 175) * dry
    cut(np.dstack([np.where(s > 0, 1., 0.) * a] * 3 + [a]).astype(np.float32), "hills", range(4), 55, 40, True)

    # solid out at sea, gone at the coast, where the app draws the real 1:10m shore in one flat colour
    gap = cv2.distanceTransform(np.uint8(land == 0) * 255, cv2.DIST_L2, 5)
    wet = np.clip((gap - 2) / 16, 0, 1)
    pic = np.empty((N, N, 4), np.uint8)
    pic[..., 3] = wet * wet * (3 - 2 * wet) * 255
    del gap, wet
    # the sea floor: darker with depth, with a little light on its slopes. In strips, to fit in memory.
    h[land > 0] = 0
    np.minimum(h, 0, out=h)
    for y in range(0, N, 1024):
        lo, hi = max(0, y - 32), min(N, y + 1024 + 32)
        d, cutout = h[lo:hi], slice(y - lo, y - lo + 1024)
        c = ramp(-d, [(0, COAST), (60, "#133340"), (200, "#112f3c"), (1500, "#0d2531"), (3500, "#0a1b26"), (5000, "#07131c"), (7000, "#050d14")])
        s = np.clip(.8 * light(d, 7, lo) + .5 * light(cv2.GaussianBlur(d, (0, 0), 3), 12, lo), -1, 1)[..., None]
        c += np.where(s > 0, s * np.float32([34, 58, 66]), s * np.float32([9, 20, 25]))
        pic[y:y + 1024, :, :3] = np.clip(c, 0, 255)[cutout]
    cut(pic, "sea", range(5, -1, -1), 66, 40)


def water():
    def fc(rows):
        return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": p, "geometry": mapping(g)} for g, p in rows]}
    rivers, lakes = [], []
    for parts, t in shp(SRC / "riv/ne_50m_rivers_lake_centerlines"):
        g = shapely.MultiLineString([p for p in parts if len(p) > 1]).simplify(.03)
        r = int(float(t.get("scalerank") or 9))
        rivers.append((shapely.set_precision(g, .01), {"r": r, "n": t.get("name_en") or t.get("name") or ""}))
    for parts, t in shp(SRC / "lakes/ne_10m_lakes"):
        if "eservoir" in t.get("featurecla", ""):
            continue     # a dam was not there yet
        for p in shapely.polygonize([shapely.LinearRing(p) for p in parts]).geoms:
            g = shapely.set_precision(shapely.make_valid(p.simplify(.007)), .001)
            if p.area > .04 and not g.is_empty:
                lakes.append((g, {}))
    f = OUT / "water.json"
    f.write_text(json.dumps(fc(rivers + lakes), separators=(",", ":"), ensure_ascii=False))
    print("rivers", len(rivers), "lakes", len(lakes), f.stat().st_size // 1024, "KB")


OUT.mkdir(parents=True, exist_ok=True)
water()
ground()
