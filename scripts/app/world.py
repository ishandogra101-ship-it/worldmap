"""What the two scripts that bake the look of the globe share: the world as one flat picture, 4096 by 2048."""
import json
from pathlib import Path

import cv2
import numpy as np

W, H = 4096, 2048
LAT = 90 - (np.arange(H) + .5) / H * 180


def px(r, w=W, h=H):
    """Longitude and latitude as sixteenths of a pixel, for cv2."""
    return np.round(np.column_stack([(r[:, 0] + 180) / 360 * w, (90 - r[:, 1]) / 180 * h]) * 16).astype(np.int32)


def unwrap(r):
    """A ring that crosses the date line, in one piece. One that goes round a pole is closed over it."""
    r = np.array(r, float)[:, :2]
    r[:, 0] = np.unwrap(r[:, 0], period=360)
    if abs(r[-1, 0] - r[0, 0]) > 180:
        r = np.vstack([r, [r[-1, 0], -90], [r[0, 0], -90]])
    return r


def fill(img, polygons, value):
    h, w = img.shape[:2]
    for p in polygons:
        q = [unwrap(r) for r in p]
        for s in ((-360, 0, 360) if any(np.abs(r[:, 0]).max() > 180.01 for r in q) else (0,)):
            cv2.fillPoly(img, [px(r + [s, 0], w, h) for r in q], value, shift=4)


def polygons(g):
    return [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"] if g["type"] == "MultiPolygon" else []


def geo(path):
    """The shapes of a GeoJSON file, each with its properties."""
    for f in json.loads(Path(path).read_text())["features"]:
        if f["geometry"]:
            yield f["properties"], polygons(f["geometry"])


def land(src):
    """1 on land. The coast is Natural Earth 1:10m, the same as in data/coast.pmtiles."""
    im = np.zeros((H, W), np.uint8)
    for f in ("ne_10m_land.geojson", "ne_10m_minor_islands.geojson"):
        for _, p in geo(Path(src) / f):
            fill(im, p, 1)
    return im


def away(edge):
    """How far every pixel is from the nearest marked one, round the world."""
    m = np.where(edge, 0, 1).astype(np.uint8)
    m = np.hstack([m[:, -128:], m, m[:, :128]])
    return cv2.distanceTransform(m, cv2.DIST_L2, 5)[:, 128:-128]


def flat(tiles, name):
    """Sixteen by sixteen web-map tiles as one picture in longitude and latitude."""
    big = np.zeros((4096, 4096, 3), np.uint8)
    for x in range(16):
        for y in range(16):
            big[y * 256:y * 256 + 256, x * 256:x * 256 + 256] = cv2.imread(str(Path(tiles) / name.format(x=x, y=y)))
    la = np.radians(np.clip(LAT, -85.05, 85.05))
    my = ((1 - np.arcsinh(np.tan(la)) / np.pi) / 2 * 4096 - .5).astype(np.float32)
    return big, np.tile(np.arange(W, dtype=np.float32), (H, 1)), np.tile(my[:, None], (1, W))
