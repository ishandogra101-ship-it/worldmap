"""Cuts the painted ground into map tiles: the sea floor in blue, and the mountains as light and shadow.

  .cache/venv/bin/python scripts/app/ground.py <folder with the Natural Earth files> <out: public/ground>

One picture does both jobs. At sea it is solid paint; on land it is see-through black and white, so the
colours of the states show. Near a coast the sea paint fades out, and the sharp 1:10m coastline that the
app draws in one flat colour shows instead. Sources: Natural Earth shaded relief, ocean bottom, land,
rivers and lakes, all public domain.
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

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
N = 8192                                   # 512-pixel tiles, zoom 0 to 4


def merc(img):
    h, w = img.shape[:2]
    y = (np.arange(N) + 0.5) / N
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y))))
    x = (np.arange(N) + 0.5) / N * w - 0.5
    mx, my = np.meshgrid(x.astype(np.float32), ((90 - lat) / 180 * h - 0.5).astype(np.float32))
    return cv2.remap(img, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)


def ramp(v, stops):
    xs = [s[0] for s in stops]
    cs = np.array([[int(s[1][i:i + 2], 16) for i in (5, 3, 1)] for s in stops], np.float32)   # blue first, as cv2 likes
    return np.dstack([np.interp(v, xs, cs[:, k]).astype(np.float32) for k in range(3)])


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


def tiles():
    sr = merc(cv2.imread(str(SRC / "sr/SR_50M.tif"), cv2.IMREAD_GRAYSCALE)).astype(np.float32)
    ob = merc(cv2.cvtColor(cv2.imread(str(SRC / "ob/OB_50M/OB_50M.tif")), cv2.COLOR_BGR2GRAY)).astype(np.float32)

    # where the land is, drawn at the size of the picture
    land = np.zeros((N, N), np.uint8)
    for parts, _ in shp(SRC / "land/ne_50m_land"):
        polys = []
        for p in parts:
            lat = np.clip(p[:, 1], -85.05, 85.05)
            y = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * N
            polys.append(np.stack([(p[:, 0] + 180) / 360 * N, y], 1).astype(np.int32))
        cv2.fillPoly(land, polys, 255)

    # what is darker or lighter than flat ground, as black and white with opacity; big ranges must show from afar
    flat = np.bincount(sr.astype(np.uint8).ravel(), minlength=256)[100:250].argmax() + 100
    far = cv2.addWeighted(cv2.GaussianBlur(sr, (0, 0), 2.0), .6, cv2.GaussianBlur(sr, (0, 0), 6.4), .75, -.35 * flat)
    near = cv2.addWeighted(sr, .75, cv2.GaussianBlur(sr, (0, 0), 6.4), .45, -.2 * flat)

    # the sea from deep (0) to shallow (1); sun on the slopes gives the floor its shape
    lo, hi = np.percentile(ob[land == 0], 3), np.percentile(ob[land == 0], 97)
    deep = np.clip((ob - lo) / (hi - lo), 0, 1)
    low = cv2.GaussianBlur(deep, (0, 0), 40)
    deep = np.clip(low + (deep - low) * 1.5, 0, 1)
    sea = ramp(deep, [(0, "#081a63"), (.35, "#0f3390"), (.65, "#1a5cb4"), (.88, "#2e8bc4"), (1, "#4db3cf")])
    # solid out at sea, gone at the coast
    gap = cv2.distanceTransform(np.uint8(land == 0) * 255, cv2.DIST_L2, 5)
    wet = np.clip((gap - 1.5) / 11, 0, 1)
    wet = wet * wet * (3 - 2 * wet)

    total = 0
    for z in range(5):
        k = 2 ** z
        d = ((far if z < 3 else near) - flat) / 34.0
        d = np.sign(d) * np.abs(d) ** .8
        hill = np.clip(np.where(d > 0, d * 82, -d * 158), 0, 185) * (.92, .92, .85, .66, .52)[z]
        # one picture, colours already multiplied, so that shrinking it does not smear the sea over the land
        a = np.where(land > 0, hill, wet * 255).astype(np.float32)
        c = np.where((land > 0)[..., None], np.where(d[..., None] > 0, 255., 0.), sea).astype(np.float32)
        rgba = np.dstack([c * (a[..., None] / 255), a])
        if k * 512 < N:
            rgba = cv2.resize(rgba, (512 * k, 512 * k), interpolation=cv2.INTER_AREA)
        a = rgba[..., 3:]
        img = np.dstack([np.clip(rgba[..., :3] / np.maximum(a, 1) * 255, 0, 255), a]).astype(np.uint8)
        img = cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA)
        (OUT / str(z)).mkdir(parents=True, exist_ok=True)

        def cut(xy, img=img, z=z):
            x, y = xy
            p = OUT / f"{z}/{x}-{y}.webp"
            Image.fromarray(img[y * 512:(y + 1) * 512, x * 512:(x + 1) * 512]).save(p, quality=58 if z < 4 else 44, alpha_quality=35 if z < 4 else 25, method=4)
            return p.stat().st_size
        with ThreadPoolExecutor(4) as pool:
            size = sum(pool.map(cut, [(x, y) for x in range(k) for y in range(k)]))
        total += size
        print("zoom", z, size // 1024, "KB", flush=True)
    print("in all", total // 1024, "KB; flat ground is", flat)


def water():
    def fc(rows):
        return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": p, "geometry": mapping(g)} for g, p in rows]}
    rivers, lakes = [], []
    for parts, t in shp(SRC / "riv/ne_50m_rivers_lake_centerlines"):
        g = shapely.MultiLineString([p for p in parts if len(p) > 1]).simplify(.03)
        r = int(float(t.get("scalerank") or 9))
        rivers.append((shapely.set_precision(g, .01), {"r": r, "n": t.get("name_en") or t.get("name") or ""}))
    for parts, t in shp(SRC / "lakes/ne_50m_lakes"):
        if "eservoir" in t.get("featurecla", ""):
            continue     # a dam was not there yet
        for p in shapely.polygonize([shapely.LinearRing(p) for p in parts]).geoms:
            g = shapely.set_precision(shapely.make_valid(p.simplify(.02)), .01)
            if p.area > .15 and not g.is_empty:
                lakes.append((g, {}))
    f = OUT / "water.json"
    f.write_text(json.dumps(fc(rivers + lakes), separators=(",", ":"), ensure_ascii=False))
    print("rivers", len(rivers), "lakes", len(lakes), f.stat().st_size // 1024, "KB")


OUT.mkdir(parents=True, exist_ok=True)
water()
tiles()
