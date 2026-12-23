"""The sea, from Natural Earth's 1:10m coastline, as vector tiles by zoom level.

The app paints this over the states, so every state on the map ends exactly at
the real shore, at any zoom, whichever source its border came from. The tiles
are one file; a browser asks for only the pieces it can see.
"""
import gzip, json, math, sys
from multiprocessing import Pool
import mapbox_vector_tile
import numpy as np
import shapely
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from common import ROOT, SRC

TOP = 7          # 1:10m has no more to show beyond this; the browser enlarges it
EXTENT = 4096
G = {}


def merc(c):
    lat = np.clip(c[:, 1], -85.0511, 85.0511)
    return np.c_[(c[:, 0] + 180) / 360, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2]


def tile(zxy):
    z, x, y = zxy
    n = 2 ** z
    pad = 64 / EXTENT / n
    box = shapely.box(x / n - pad, y / n - pad, (x + 1) / n + pad, (y + 1) / n + pad)
    idx = G["tree"][z].query(box, predicate="intersects")
    ps = G["land"][z][idx]
    land = shapely.union_all(shapely.intersection(ps, box)) if len(ps) else shapely.Polygon()
    if land.is_empty:
        sea, shore = box, None
    else:
        sea = shapely.difference(box, land)
        shore = shapely.intersection(shapely.union_all(shapely.boundary(ps)), box)
    if sea.is_empty:
        return zxy, None

    def local(g):
        # put on the tile's whole-number grid here, or the encoder does it and can lose a ring that then crosses itself
        return shapely.set_precision(shapely.transform(g, lambda c: np.c_[(c[:, 0] * n - x) * EXTENT, (1 - (c[:, 1] * n - y)) * EXTENT]), 1)
    sea = local(sea)
    sea = shapely.multipolygons([[p for p in shapely.get_parts(sea) if p.geom_type == "Polygon"]])[0]
    if sea.is_empty:
        return zxy, None
    layers = [dict(name="sea", features=[dict(geometry=sea, properties={})])]
    if shore is not None and not shore.is_empty:
        layers.append(dict(name="shore", features=[dict(geometry=local(shore), properties={})]))
    data = mapbox_vector_tile.encode(layers, default_options=dict(extents=EXTENT))
    back = mapbox_vector_tile.decode(data)["sea"]["features"][0]["geometry"]
    ps = [back["coordinates"]] if back["type"] == "Polygon" else back["coordinates"]
    drawn = sum(shapely.Polygon(p[0], p[1:]).area for p in ps)
    if abs(drawn - sea.area) > 0.001 * EXTENT ** 2:
        raise ValueError(f"tile {zxy}: {drawn / EXTENT ** 2:.0%} sea written, should be {sea.area / EXTENT ** 2:.0%}")
    return zxy, gzip.compress(data, 9, mtime=0)


def main():
    raw = []
    for f in ("land", "minor_islands"):
        raw += [shapely.geometry.shape(x["geometry"]) for x in json.loads((SRC / f"ne/{f}.geojson").read_text())["features"]]
    raw = shapely.get_parts(np.array(raw, dtype=object))
    raw = shapely.make_valid(shapely.transform(raw, merc))
    G["land"], G["tree"] = {}, {}
    for z in range(TOP + 1):
        px = 1 / 2 ** z / 512
        g = raw if z == TOP else shapely.make_valid(shapely.simplify(raw, px / 2))
        # twice, because mending a shape can put its pieces inside a bundle: Antarctica was lost that way
        g = np.array([p for p in shapely.get_parts(shapely.get_parts(g)) if p.geom_type == "Polygon" and p.area > (px * px if z < TOP else 0)], dtype=object)
        G["land"][z], G["tree"][z] = g, shapely.STRtree(g)
    out = ROOT / "public/data/coast.pmtiles"
    todo = [(z, x, y) for z in range(TOP + 1) for x in range(2 ** z) for y in range(2 ** z)]
    with Pool(4) as pool:
        got = dict(pool.imap_unordered(tile, todo, chunksize=32))
    with open(out, "wb") as f:
        w = Writer(f)
        for zxy in sorted(got, key=lambda t: zxy_to_tileid(*t)):
            if got[zxy]:
                w.write_tile(zxy_to_tileid(*zxy), got[zxy])
        w.finalize(dict(tile_type=TileType.MVT, tile_compression=Compression.GZIP, min_zoom=0, max_zoom=TOP, min_lon_e7=-1800000000, min_lat_e7=-850511287, max_lon_e7=1800000000, max_lat_e7=850511287, center_zoom=2, center_lon_e7=0, center_lat_e7=200000000),
                   dict(attribution="Natural Earth", vector_layers=[dict(id="sea", fields={}), dict(id="shore", fields={})]))
    sizes = sorted((len(v) for v in got.values() if v), reverse=True)
    print(f"{sum(v is not None for v in got.values())} tiles, {out.stat().st_size / 1e6:.1f} MB, largest {sizes[0] / 1000:.0f} KB")


if __name__ == "__main__":
    main()
