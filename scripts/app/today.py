"""Rough outlines of today's countries, for the little "where have you been" map.

  .cache/venv/bin/python scripts/app/today.py

Reads the last border file and writes public/data/today.json: [{name, rings}, ...], in tenths of a degree.
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

import shapely

sys.path.insert(0, str(Path(__file__).parent))
from colours import arcs_to_geoms  # noqa: E402

DATA = Path(__file__).resolve().parents[2] / "public/data"
last = sorted((DATA / "borders").glob("era_??.json"))[-1]
by = defaultdict(list)
for p, g in arcs_to_geoms(json.loads(last.read_text()), "b"):
    if p["TO"] >= 2024:
        by[p["NAME"]].append(g)
out = []
for name, gs in sorted(by.items()):
    parts = sorted((x for x in shapely.get_parts(shapely.union_all(gs)) if x.geom_type == "Polygon"), key=lambda x: -x.area)
    keep = [x for i, x in enumerate(parts) if i == 0 or x.area > .6][:30]
    rings = []
    for x in keep:
        s = shapely.simplify(x, min(.25, x.area ** .5 / 8))
        rings.append([[round(a, 1), round(b, 1)] for a, b in shapely.get_coordinates(s.exterior)[:-1]])
    out.append({"name": name, "rings": rings})
f = DATA / "today.json"
f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print(len(out), "countries", f.stat().st_size // 1024, "KB")
print(", ".join(o["name"] for o in out))
