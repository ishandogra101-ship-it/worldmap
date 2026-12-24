"""The rivers for the view from afar, and for when the detailed ones do not load.

  .cache/venv/bin/python -I scripts/app/ground.py <Natural Earth files> <out: public/ground>

They are Natural Earth's at 1:50m, with how big each one is. The lakes are made by lakes.py, because they need years.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import mapping

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])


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


rows = []
for parts, t in shp(SRC / "riv/ne_50m_rivers_lake_centerlines"):
    g = shapely.MultiLineString([p for p in parts if len(p) > 1]).simplify(.03)
    rows.append({"type": "Feature", "properties": {"r": int(float(t.get("scalerank") or 9)), "n": t.get("name_en") or t.get("name") or ""}, "geometry": mapping(shapely.set_precision(g, .01))})
OUT.mkdir(parents=True, exist_ok=True)
f = OUT / "water.json"
f.write_text(json.dumps({"type": "FeatureCollection", "features": rows}, separators=(",", ":"), ensure_ascii=False))
print(len(rows), "rivers,", f.stat().st_size // 1024, "KB")
