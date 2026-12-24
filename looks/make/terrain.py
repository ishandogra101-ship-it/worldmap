"""Cuts the ground of the three trial looks into map tiles.

  python terrain.py <folder with earth.jpg, SR_50M.tif, OB_50M.tif> <out>

Sources: NASA Blue Marble Next Generation; Natural Earth shaded relief and ocean bottom. All public domain.
"""
import sys
from pathlib import Path
import cv2
import numpy as np

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
N = 4096                                   # 1024-pixel tiles down to zoom 2


def merc(img):
    h, w = img.shape[:2]
    y = (np.arange(N) + 0.5) / N
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y))))
    x = (np.arange(N) + 0.5) / N * w - 0.5
    mx, my = np.meshgrid(x.astype(np.float32), ((90 - lat) / 180 * h - 0.5).astype(np.float32))
    return cv2.remap(img, mx, my, cv2.INTER_AREA if w > N else cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)


def ramp(v, stops):
    """Colours along a scale; stops are (value, '#rrggbb')."""
    xs = [s[0] for s in stops]
    cs = np.array([[int(s[1][i:i + 2], 16) for i in (5, 3, 1)] for s in stops], float)   # blue first, as cv2 likes
    return np.dstack([np.interp(v, xs, cs[:, k]) for k in range(3)])


def save(name, img, ext, opts):
    for z in range(3):
        k = 2 ** z
        lev = cv2.resize(img, (1024 * k, 1024 * k), interpolation=cv2.INTER_AREA) if k < 4 else img
        for x in range(k):
            for y in range(k):
                p = OUT / name / f"{z}-{x}-{y}.{ext}"
                p.parent.mkdir(parents=True, exist_ok=True)
                cv2.imwrite(str(p), lev[y * 1024:(y + 1) * 1024, x * 1024:(x + 1) * 1024], opts)


earth = merc(cv2.imread(str(SRC / "earth/earth.jpg"))).astype(np.float32)
sr = merc(cv2.imread(str(SRC / "sr/SR_50M.tif"), cv2.IMREAD_GRAYSCALE)).astype(np.float32)
ob = merc(cv2.imread(str(SRC / "ob/OB_50M/OB_50M.tif"))).astype(np.float32)

# mountains: what is darker or lighter than flat ground, as black and white with opacity
flat = np.bincount(sr.astype(np.uint8).ravel(), minlength=256)[100:250].argmax() + 100
sr = cv2.addWeighted(cv2.GaussianBlur(sr, (0, 0), 1.0), .6, cv2.GaussianBlur(sr, (0, 0), 3.2), .75, -.35 * flat)   # big ranges must show from afar
d = (sr - flat) / 34.0
d = np.sign(d) * np.abs(d) ** 0.8
shade = np.zeros((N, N, 4), np.uint8)
shade[..., :3] = np.where(d[..., None] > 0, 255, 0)
shade[..., 3] = np.clip(np.where(d > 0, d * 110, -d * 190), 0, 215)
save("shade", shade, "webp", [cv2.IMWRITE_WEBP_QUALITY, 82])

# the sea floor alone, as one grey picture from deep (0) to shallow (1)
g = cv2.cvtColor(ob.astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32)
lo, hi = np.percentile(g, 2), np.percentile(g, 96)
deep = np.clip((g - lo) / (hi - lo), 0, 1)

# 1: from space. The satellite picture, richer
hsv = cv2.cvtColor(np.clip(earth, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
hsv[..., 1] = np.clip(hsv[..., 1] * 1.25, 0, 255)
hsv[..., 2] = np.clip((hsv[..., 2] / 255) ** 0.78 * 268, 0, 255)
save("space", cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR), "jpg", [cv2.IMWRITE_JPEG_QUALITY, 84])
# 2: a painted globe. Lapis and turquoise water
save("paint", ramp(deep, [(0, "#0a1c6b"), (.45, "#123a9c"), (.75, "#1f63bd"), (1, "#3f9fc9")]).astype(np.uint8), "jpg", [cv2.IMWRITE_JPEG_QUALITY, 84])
# 3: daylight. Bright sea-green water
save("day", ramp(deep, [(0, "#006a86"), (.45, "#0091a6"), (.75, "#17b3b6"), (1, "#6fd8c9")]).astype(np.uint8), "jpg", [cv2.IMWRITE_JPEG_QUALITY, 84])
cv2.imwrite(str(SRC / "check.jpg"), np.hstack([cv2.resize(np.clip(i, 0, 255).astype(np.uint8), (700, 700)) for i in (cv2.imread(str(OUT / "space/0-0-0.jpg")), cv2.imread(str(OUT / "paint/0-0-0.jpg")), cv2.imread(str(OUT / "day/0-0-0.jpg")), np.dstack([128 * (1 - shade[..., 3] / 255.) + shade[..., 0] * (shade[..., 3] / 255.)] * 3))]))
print("flat ground is", flat)
