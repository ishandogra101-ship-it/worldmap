"""Gives every state and people a colour that no neighbour shares, in any year.

  .cache/venv/bin/python scripts/app/colours.py

Reads the border and people files and writes public/data/colours.json:
  states   name of the state -> number of its colour, the same in every year
  peoples  name of the people -> number of its shade
Nothing about the borders is changed.
"""
import json
import random
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape

DATA = Path(__file__).resolve().parents[2] / "public/data"
K_STATES, K_PEOPLES = 10, 7


def arcs_to_geoms(t, name):
    """The shapes of one layer of a topology, with their properties."""
    sx, sy = t["transform"]["scale"]
    tx, ty = t["transform"]["translate"]
    arcs = []
    for a in t["arcs"]:
        p = np.cumsum(np.array(a, float), axis=0)
        arcs.append(p * (sx, sy) + (tx, ty))

    def ring(ids):
        out = []
        for i in ids:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.append(a if not out else a[1:])
        return np.vstack(out)

    for g in t["objects"][name]["geometries"]:
        polys = [g["arcs"]] if g["type"] == "Polygon" else g.get("arcs", []) if g["type"] == "MultiPolygon" else []
        shapes = [shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in polys if len(ring(p[0])) > 3]
        if shapes:
            yield g["properties"], shapely.make_valid(shapely.MultiPolygon(shapes))


def neighbours(rows, reach):
    """Pairs of names that stand within `reach` degrees of each other in the same year, and how much that matters."""
    geoms = [r[1] for r in rows]
    tree = shapely.STRtree(geoms)
    a, b = tree.query(geoms, predicate="dwithin", distance=reach)
    out = defaultdict(float)
    for i, j in zip(a, b):
        if i >= j:
            continue
        (n, _, f1, t1, s1), (m, _, f2, t2, s2) = rows[i], rows[j]
        years = min(t1, t2) - max(f1, f2) + 1
        if n != m and years > 0:
            k = (n, m) if n < m else (m, n)
            out[k] += years * min(s1, s2) ** .5
    return out


def colour(pairs, sizes, k, seed=1):
    names = sorted(sizes)
    ix = {n: i for i, n in enumerate(names)}
    near = [dict() for _ in names]
    for (n, m), w in pairs.items():
        near[ix[n]][ix[m]] = near[ix[m]][ix[n]] = w
    rnd = random.Random(seed)
    got = [-1] * len(names)
    seen = [set() for _ in names]
    left = set(range(len(names)))
    count = [0] * k
    while left:      # most hemmed in first
        i = max(left, key=lambda n: (len(seen[n]), len(near[n]), n))
        left.remove(i)
        cost = [0.] * k
        for j, w in near[i].items():
            if got[j] >= 0:
                cost[got[j]] += 1e6 + w
        c = min(range(k), key=lambda c: (cost[c], count[c], c))
        got[i] = c
        count[c] += 1
        for j in near[i]:
            seen[j].add(c)
    # then repair what is left: move one of a clashing pair, never straight back
    table = np.zeros((len(names), k))
    for i in range(len(names)):
        for j in near[i]:
            table[i, got[j]] += 1
    clash = lambda: sum(table[i, got[i]] for i in range(len(names))) / 2
    best, keep, tabu = clash(), got[:], {}
    for step in range(200000):
        now = [i for i in range(len(names)) if table[i, got[i]]] if step % 50 == 0 or not step else now
        now = [i for i in now if table[i, got[i]]]
        if not now:
            now = [i for i in range(len(names)) if table[i, got[i]]]
            if not now:
                keep = got[:]; best = 0
                break
        move = None
        for i in rnd.sample(now, min(12, len(now))):
            for c in range(k):
                if c == got[i]:
                    continue
                d = table[i, c] - table[i, got[i]]
                if tabu.get((i, c), -1) > step and d >= 0:
                    continue
                key = (d, rnd.random())
                if move is None or key < move[0]:
                    move = (key, i, c)
        if move is None:
            continue
        _, i, c = move
        old = got[i]
        tabu[(i, old)] = step + 8 + rnd.randrange(12)
        got[i] = c
        for j in near[i]:
            table[j, old] -= 1
            table[j, c] += 1
            if table[j, got[j]] and j not in now:
                now.append(j)
        if step % 200 == 0:
            n = clash()
            if n < best:
                best, keep = n, got[:]
    n = clash()
    if n < best:
        best, keep = n, got[:]
    left = [(names[i], names[j]) for i in range(len(names)) for j in near[i] if i < j and keep[i] == keep[j]]
    print(f"  {len(names)} names, {len(pairs)} pairs of neighbours, most for one name {max(map(len, near))}, pairs sharing a colour: {len(left)}")
    return dict(zip(names, keep)), left


def states():
    pairs, sizes = defaultdict(float), defaultdict(float)
    for f in sorted((DATA / "borders").glob("era_??.json")):
        rows = []
        for p, g in arcs_to_geoms(json.loads(f.read_text()), "b"):
            n = (p.get("SUBJECTO") or p.get("NAME") or "").strip()
            if n:
                rows.append((n, g, p["FROM"], p["TO"], g.area))
                sizes[n] = max(sizes[n], g.area)
        for k, w in neighbours(rows, .15).items():
            pairs[k] += w
    return colour(pairs, sizes, K_STATES)


def peoples():
    pairs, sizes = defaultdict(float), defaultdict(float)
    for f in sorted((DATA / "peoples").glob("peoples_??.json")):
        rows = [(p["N"], g, p["FROM"], p["TO"], g.area) for p, g in arcs_to_geoms(json.loads(f.read_text()), "p") if p.get("K") != "broad"]
        for r in rows:
            sizes[r[0]] = max(sizes[r[0]], r[4])
        for k, w in neighbours(rows, .02).items():
            pairs[k] += w
    return colour(pairs, sizes, K_PEOPLES)


if __name__ == "__main__":
    out = DATA / "colours.json"
    old = json.loads(out.read_text()) if out.exists() else {}
    for part in sys.argv[1:] or ["states", "peoples"]:      # "peoples" alone leaves the states as they are
        old[part], left = {"states": states, "peoples": peoples}[part]()
        if part == "states" and left:
            sys.exit(f"neighbours still share a colour: {left[:20]}")
    out.write_text(json.dumps(old, ensure_ascii=False, separators=(",", ":")))
    print(out.stat().st_size // 1024, "KB")
