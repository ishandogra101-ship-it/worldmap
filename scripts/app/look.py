"""Paints the two pictures of the Earth that the globe wears from afar.

  .cache/venv/bin/python -I scripts/app/look.py <NASA tiles> <height tiles> <Natural Earth files> <out: public/data/look>

sat.jpg      the photograph, graded, with the water of the last two centuries taken out again: this is the Earth of old years
sat-now.jpg  the photograph as it is, only round the lakes that people made or dried up
atlas.jpg    pale land that warms with height, and a sea that deepens away from the shore
land.webp    how far every spot is from the coast

The NASA tiles are Blue Marble with relief and sea floor, zoom 4, named 4_x_y.jpeg, from gibs.earthdata.nasa.gov.
The height tiles are the "terrarium" tiles of the AWS Terrain Tiles, zoom 4, named 4_x_y.png.
lakes.json has to be made first, with lakes.py.
"""
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from world import H, LAT, W, away, fill, flat, geo, land  # noqa: E402

NASA, HIGH, SRC, OUT = map(Path, sys.argv[1:5])
soft = lambda a, s: cv2.GaussianBlur(a, (0, 0), s)
save = lambda name, a, *how: cv2.imwrite(str(OUT / name), np.clip(a, 0, 255).astype(np.uint8), list(how))

LAND = land(SRC)
sd = away(LAND == 0) - away(LAND == 1)
on = soft(np.clip(sd / 1.6 + .5, 0, 1).astype(np.float32), .8)[..., None]
save("land.webp", 128 + sd * 8, cv2.IMWRITE_WEBP_QUALITY, 90)
lat = np.abs(LAT)[:, None]

# the water that came or went
came, went = np.zeros((H, W), np.uint8), np.zeros((H, W), np.uint8)
for p, shape in geo(OUT / "lakes.json"):
    if p.get("f", 0) > 1800:
        fill(came, shape, 1)
    elif "t" in p:
        fill(went, shape, 1)
ring = lambda a, n: cv2.dilate(a, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * n + 1, 2 * n + 1)))

big, X, Y = flat(NASA, "4_{x}_{y}.jpeg")
now = cv2.remap(big, X, Y, cv2.INTER_LINEAR)
old = cv2.inpaint(now, ring(came, 2), 5, cv2.INPAINT_TELEA)
# a lake that has dried up is painted in the colours of the lakes that are still there
wet = np.array([42, 27, 11], np.float32)
g = soft(went.astype(np.float32), .9)[..., None]
old = old * (1 - g) + wet * g


def grade(s):
    """Calmer sea, a little more light on the land. The same sums are in src/map/globe/shaders.ts, for the tiles close in."""
    s = s.astype(np.float32) / 255
    m = s.mean(2, keepdims=True)
    sea = np.array([.235, .150, .070]) * (.55 + 1.9 * np.clip(soft(s, 1.2).max(2, keepdims=True) - .05, 0, .5))
    earth = np.clip((m + (s - m) * .86) ** .86 * 1.04, 0, 1)
    ice = np.clip((lat - 66) / 6, 0, 1)[..., None] * np.clip((m - .45) * 5, 0, 1)
    out = sea * (1 - on) + earth * on
    return (out * (1 - ice) + earth * ice) * 255


sat = grade(old)
save("sat.jpg", sat, cv2.IMWRITE_JPEG_QUALITY, 86)
half = lambda a: cv2.resize(a.astype(np.float32), (W // 2, H // 2), interpolation=cv2.INTER_AREA)
near = half(ring(came | went, 7))[..., None] > 0
save("sat-now.jpg", np.where(near, half(grade(now)), 70), cv2.IMWRITE_JPEG_QUALITY, 86)

big, X, Y = flat(HIGH, "4_{x}_{y}.png")
b = big.astype(np.float32)
metres = cv2.remap(b[..., 2] * 256 + b[..., 1] + b[..., 0] / 256 - 32768, X, Y, cv2.INTER_LINEAR)
metres = soft(metres, .7)
wide = np.maximum(np.cos(np.radians(LAT)), .12)[:, None]
gx, gy = cv2.Sobel(metres, cv2.CV_32F, 1, 0, scale=1 / 8) / wide, cv2.Sobel(metres, cv2.CV_32F, 0, 1, scale=1 / 8)
light = np.clip((gx + gy) / 1500, -1, 1) * np.clip((82 - lat) / 6, 0, 1)      # from the north-west

high = np.clip(soft(np.maximum(metres, 0), 1.6) / 6200, 0, 1)
steps = [0, .06, .18, .36, .6, 1]
ramp = np.array([[222, 230, 221], [229, 232, 220], [233, 227, 213], [221, 211, 198], [214, 208, 203], [250, 250, 250]], np.float32)
earth = np.dstack([np.interp(high, steps, ramp[:, 2 - i]) for i in range(3)])
white = np.clip((lat - 60) / 4, 0, 1) * np.clip((now.mean(2) / 255 - .5) * 6, 0, 1)
earth = earth * (1 - white[..., None]) + np.array([252, 250, 247]) * white[..., None]
earth *= 1 + np.clip(light * 1.1, -.6, .5)[..., None] * .40
deep = np.clip(1 + soft(np.minimum(metres, 0), 1.4) / 6000, 0, 1)
floor = np.clip(deep * .8 + .1 + light * .55, 0, 1)[..., None]
shore = np.exp(-np.clip(-sd, 0, 400) / 26.)[..., None]
water = np.array([214, 190, 160]) * (1 - floor) + np.array([226, 207, 182]) * floor
water = water * (1 - shore * .55) + np.array([233, 219, 200]) * shore * .55
save("atlas.jpg", water * (1 - on) + earth * on, cv2.IMWRITE_JPEG_QUALITY, 88)
