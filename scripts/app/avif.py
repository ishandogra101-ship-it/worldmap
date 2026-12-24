"""Writes a lighter AVIF copy beside every ground tile. Browsers that cannot read it fall back to the WebP.

  .cache/venv/bin/python scripts/app/avif.py public/ground
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image


def one(p):
    out = p.with_suffix(".avif")
    Image.open(p).save(out, quality=34 if p.parent.name in "01" else 30, speed=5, max_threads=1)
    return p.stat().st_size, out.stat().st_size


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as pool:
        r = list(pool.map(one, sorted(Path(sys.argv[1]).glob("*/*.webp")), chunksize=8))
    print(len(r), "tiles", sum(a for a, _ in r) // 1024, "KB ->", sum(b for _, b in r) // 1024, "KB")
