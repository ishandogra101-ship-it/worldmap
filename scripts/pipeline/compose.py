"""Lay the chosen shapes over each other so that every year is one clean map.

The world is worked in small squares. A square only has to be recomputed when
something inside it changes, so four thousand years of history come down to the
few hundred different arrangements each square ever had.

In every arrangement: no two states overlap, neighbours share one line, and the
strips left over because a source drew its coast or its border roughly are given
to the state they lie against. Anything wider than that stays blank.
"""
import collections, json, math, pickle, sys, time
from multiprocessing import Pool
from pathlib import Path
import numpy as np
import shapely
from shapely.affinity import scale
from common import LAST, SRC, WORK, from_hist, km2
from sources import GRID, polygons, snap

FIRST = from_hist(-3000)
CS = 1886
SIDE, EDGE = 5, 0.5
SLOP = {False: 0.11, True: 0.06}   # half-width, in degrees, of a strip that is drawing error: about 12 km before 1886, 6 km after
SEA = 0.1                          # how far a coastal state is drawn out under the sea, which is painted on top
SAME = 0.5                         # overlap at which two outlines count as agreeing (as in rules.py)
G = {}


def flat(g):
    """Only the areas. Cutting along a shared line also returns bits of the line."""
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    ps = [p for p in shapely.get_parts(g) if p.geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(np.array(ps, dtype=object), grid_size=GRID) if ps else shapely.Polygon()


def u(gs):
    gs = [g for g in (flat(g) for g in gs if g is not None) if not g.is_empty]
    return shapely.union_all(np.array(gs, dtype=object), grid_size=GRID) if gs else shapely.Polygon()


def minus(a, b):
    a, b = flat(a), flat(b)
    return a if b.is_empty else flat(shapely.difference(a, b, grid_size=GRID))


def meet(a, b):
    return flat(shapely.intersection(flat(a), flat(b), grid_size=GRID))


def solid(g, r, k):
    """The parts of g wider than 2r. k is the shrinking of a degree of longitude at this latitude."""
    if g is None or g.is_empty:
        return shapely.Polygon()
    s = scale(g, k, 1, origin=(0, 0))
    s = shapely.buffer(shapely.buffer(s, -r, quad_segs=2), r * 1.05, quad_segs=2)
    if s.is_empty:
        return shapely.Polygon()
    return meet(scale(s, 1 / k, 1, origin=(0, 0)), g)


def inside(k, o):
    """Is Cliopatria's shape k a part of o? Judged on the whole outlines, once."""
    key = (k["id"], o["id"])
    if key not in G["inside"]:
        a, b = coarse(k), coarse(o)
        G["inside"][key] = k["km2"] < 0.6 * o["km2"] and km2(shapely.intersection(a, b)) > 0.9 * km2(a)
    return G["inside"][key]


def swallowed(k, o):
    """Does the bigger outline o cover a good part of the state k?"""
    key = (k["id"], o["id"], "part")
    if key not in G["inside"]:
        a, b = coarse(k), coarse(o)
        G["inside"][key] = k["km2"] < 0.6 * o["km2"] and km2(shapely.intersection(a, b)) > 0.25 * km2(a)
    return G["inside"][key]


def coarse(s):
    if s["id"] not in G["coarse"]:
        G["coarse"][s["id"]] = shapely.make_valid(shapely.simplify(s["geom"], 0.03))
    return G["coarse"][s["id"]]


def name_of(s):
    """(name, realm, article): what a piece of the map is called and whom it answers to."""
    if s["src"] == "ohm":
        m = s["match"]
        if m:
            return m[0], m[2] or m[0], m[3]
        w = G["wd"].get(s["qid"] or "", {})
        return w.get("label") or s["name"], s["tags"].get("empire") or w.get("label") or s["name"], w.get("wp")
    return s["name"], s["whole"] or s["name"], s["wp"]


def once(memo, key, make):
    """One year's map differs from the last by a state or two. Everything else is reused."""
    if key not in memo:
        memo[key] = make()
    return memo[key]


def cells_of(g, size=0.5):
    """Long strips cut into short ones, so that a change at one end leaves the other end alone."""
    out = []
    for c in shapely.get_parts(g):
        if c.is_empty:
            continue
        x0, y0, x1, y1 = c.bounds
        if max(x1 - x0, y1 - y0) <= size:
            out.append(c)
            continue
        xs, ys = np.arange(math.floor(x0 / size), math.ceil(x1 / size)) * size, np.arange(math.floor(y0 / size), math.ceil(y1 / size)) * size
        gx, gy = np.meshgrid(xs, ys)
        boxes = shapely.box(gx.ravel(), gy.ravel(), gx.ravel() + size, gy.ravel() + size)
        shapely.prepare(c)
        boxes = boxes[shapely.intersects(c, boxes)]
        out += [p for p in shapely.get_parts(shapely.intersection(c, boxes, grid_size=GRID)) if p.geom_type == "Polygon"]
    return out


def arrange(active, cut, land, modern, k, memo):
    r = SLOP[modern]
    pieces = []

    def over(s):
        """What the better sources have already put on the ground this shape covers."""
        c = cut[s["id"]]
        return [g for t, g in pieces if once(memo, ("meets", s["id"], t["id"]), lambda: shapely.intersects(c, cut[t["id"]]) or bool(shapely.intersects(c, g)))]

    def put(s, how, base=None):
        above = over(s)
        g = cut[s["id"]] if base is None else base

        def make():
            left = minus(g, u(above)) if above else g
            if how == "rest" and not (left.is_empty or left.area > 0.97 * g.area):
                # what is left of a rougher source once the better ones are down, without the shavings along their edges
                if not (left.area > 0.6 * g.area and s["km2"] < 3000):
                    left = solid(left, SLOP[False], k)
            return polygons(left)
        g = once(memo, ("put", s["id"], how, id(g), *map(id, above)), make)
        if g is not None and not g.is_empty:
            pieces.append((s, g))

    size = lambda s: s["km2"]
    cs = [s for s in active if s["src"] == "cshapes"]
    ohm = [s for s in active if s["src"] == "ohm" and not s["claim"]]
    claims = {s["match"][0]: s for s in active if s["src"] == "ohm" and s["claim"]}
    clio = [s for s in active if s["src"] == "clio"]
    named = {o["match"][0] for o in ohm if o["match"]}
    # vassals, and any other state Wikidata vouches for, that a bigger outline would otherwise swallow
    part = [s for s in clio if s["name"] not in named and (
        (s.get("real") and any(swallowed(s, o) for o in ohm)) or (s["whole"] and s["whole"] != s["name"] and any(inside(s, o) for o in ohm)))]
    ids = {s["id"] for s in part}

    for s in sorted(cs, key=size):
        put(s, "all")
    fixed = [s for s in clio if "fix" in s]     # old corrections nothing else settles
    ids |= {s["id"] for s in fixed}
    part = [s for s in part if "fix" not in s]
    for s in sorted(fixed, key=lambda s: (s["fix"], size(s))):
        put(s, "all")
    for s in sorted(ohm + part, key=size):
        base = None
        if s["src"] == "ohm":
            # two outlines claim the same ground: Cliopatria says which of the two states held it
            rivals = [(o, [k for k in clio if k["name"] == o["match"][0]]) for o in [*ohm, *claims.values()] if o is not s and o["match"] and not (s["match"] and s["match"][0] == o["match"][0])
                      and (s["match"] or not inside(s, o))]
            rivals = [(o, ks) for o, ks in rivals if ks and once(memo, ("meet", s["id"], o["id"]), lambda: shapely.intersects(cut[s["id"]], cut[o["id"]]))]
            if rivals:
                def settle():
                    # inside a larger outline only wide stretches count, not Cliopatria's rough edges
                    lost = [solid(meet(meet(cut[s["id"]], cut[o["id"]]), u([cut[x["id"]] for x in ks])), 0.35 if s["iou"] >= SAME and (o["claim"] or inside(s, o)) else SLOP[False], k) for o, ks in rivals]
                    return minus(cut[s["id"]], u(lost))
                base = once(memo, ("settle", s["id"], *(x["id"] for o, ks in rivals for x in [o, *ks])), settle)
        put(s, "rest" if modern else "all", base)
    # a small outline that only one source has, inside a state the sources agree on, is a part of that state
    under = {}
    for s in ohm:
        if s["match"] is None and not s["tags"].get("empire"):
            big = [k for k in clio if inside(s, k) and (k["name"] not in named or any(o["match"] and o["match"][0] == k["name"] and (inside(s, o) or o["iou"] < SAME) for o in ohm))]
            if big:
                b = min(big, key=size)
                under[s["id"]] = b["whole"] or b["name"]
    late = []
    for s in sorted((s for s in clio if s["id"] not in ids), key=lambda s: (not s.get("early"), size(s))):
        g, o = cut[s["id"]], claims.get(s["name"])
        if o is not None and o["id"] in cut:
            line = cut[o["id"]]
            late.append((s, once(memo, ("near", s["id"], o["id"]), lambda: meet(line, shapely.buffer(g, 0.25, quad_segs=2)))))
            g = once(memo, ("trim", s["id"], o["id"]), lambda: u([meet(g, line), solid(minus(g, line), SLOP[False], k)]))
        put(s, "rest", g)
    for s, g in late:   # the better outline, as far as the rougher one says it was really held
        near = [p for _, p in pieces if shapely.intersects(p, g)]
        g = once(memo, ("late", id(g), *map(id, near)), lambda: (minus(g, u(near)), near))[0]
        if not g.is_empty:
            pieces.append((s, g))
    if not pieces:
        return []

    # strips too thin to be anything but drawing error, and islets just off a held coast
    held = u([g for _, g in pieces])
    free = minus(land, held)
    if not free.is_empty:
        thin = minus(free, solid(free, r, k))
        # A small hole with held land all round it is two sources failing to meet, not
        # unclaimed country. But a hole inside one precise outline was drawn on purpose:
        # that source says the ground was someone else's, so it is not given to them.
        edge, rim = once(memo, "rims", lambda: (shapely.boundary(shapely.box(*land.bounds)), shapely.boundary(land)))
        exact = [g for s, g in pieces if s["src"] != "clio"]
        et = shapely.STRtree(exact) if exact else None
        at = shapely.STRtree([g for _, g in pieces])
        holes, meant = [], []
        for h in shapely.get_parts(free):
            if h.area <= 0 or max(h.bounds[2] - h.bounds[0], h.bounds[3] - h.bounds[1]) >= EDGE or shapely.dwithin(h, edge, GRID):
                continue
            if shapely.intersection(shapely.boundary(h), rim).length > 0.1 * h.length:
                continue
            single = len(at.query(h, predicate="dwithin", distance=2 * GRID)) == 1 and et is not None and len(et.query(h, predicate="dwithin", distance=2 * GRID)) == 1
            (meant if single and h.area > 1e-3 else holes).append(h)
        if meant:
            thin = minus(thin, u(meant))
        thin = u([thin] + holes)
        ps = [g for _, g in pieces]
        tree = shapely.STRtree(ps)
        add = collections.defaultdict(list)
        for c in cells_of(thin):
            if c.geom_type != "Polygon" or c.area < 2e-6:
                continue
            here = tree.query(c, predicate="dwithin", distance=r)
            what = ("strip", shapely.to_wkb(c), *(id(ps[i]) for i in here))
            if what in memo:
                for i, g in memo[what]:
                    add[here[i]].append(g)
                continue
            memo[what] = gave = []
            spot = {int(i): n for n, i in enumerate(here)}

            def give(i, g):
                add[i].append(g)
                gave.append((spot[int(i)], g))
            near = tree.query(c, predicate="dwithin", distance=2 * GRID)
            if len(near) == 0:
                near = tree.query(c, predicate="dwithin", distance=r)
                if len(near) > 1:
                    near = near[[int(np.argmin([shapely.distance(ps[i], c) for i in near]))]]
            if len(near) == 1:
                give(near[0], c)
            elif len(near) > 1:
                pts, who = [], []
                zone = shapely.box(*(np.array(c.bounds) + [-r, -r, r, r]))
                for i in near:
                    b = shapely.intersection(shapely.boundary(ps[i]), zone)
                    xy = shapely.get_coordinates(shapely.segmentize(b, 0.03))
                    pts.append(xy)
                    who += [i] * len(xy)
                pts = np.unique(np.c_[np.round(np.concatenate(pts), 4), who], axis=0)
                _, one = np.unique(pts[:, :2], axis=0, return_index=True)
                pts = pts[one]
                if len(pts) < 3:
                    give(near[0], c)
                    continue
                cells = shapely.get_parts(shapely.voronoi_polygons(shapely.multipoints(pts[:, :2]), extend_to=zone))
                t2 = shapely.STRtree(cells)
                a, b = t2.query(shapely.points(pts[:, :2]), predicate="intersects")
                owner = {}
                for x, y in zip(a, b):
                    owner.setdefault(y, int(pts[x, 2]))
                per = collections.defaultdict(list)
                for ci, o in owner.items():
                    per[o].append(cells[ci])
                left = c
                for o, cs_ in per.items():
                    got = meet(left, shapely.union_all(np.array(cs_, dtype=object)))
                    give(o, got)
                    left = minus(left, got)
        for i, gs in add.items():
            s, g = pieces[i]
            pieces[i] = (s, once(memo, ("grown", id(g), *map(id, gs)), lambda: (polygons(u([g] + gs)) or g, gs))[0])

    by = collections.defaultdict(list)
    for s, g in pieces:
        n = name_of(s)
        by[(n[0], under.get(s["id"], n[1]), n[2])].append((s, g))
    names = list(by)
    gs = [once(memo, ("land", *(id(g) for _, g in v)), lambda: (polygons(meet(u([g for _, g in v]), land)), v))[0] for v in by.values()]
    keep = [i for i, g in enumerate(gs) if g is not None and not g.is_empty]
    names, gs = [names[i] for i in keep], [gs[i] for i in keep]
    srcs = ["+".join(sorted({s["src"] for s, _ in by[n]})) for n in names]

    # node every line against every other, so that a shared border is the same points on both sides
    net = shapely.union_all(np.array([once(memo, ("rim", id(g)), lambda: shapely.boundary(g)) for g in gs], dtype=object), grid_size=GRID) if gs else shapely.Polygon()
    faces = shapely.get_parts(shapely.polygonize([net]))
    t = shapely.STRtree(gs)
    fi, gi = t.query(shapely.point_on_surface(faces), predicate="intersects")
    mine = collections.defaultdict(list)
    seen = set()
    for a, b in zip(fi, gi):
        if a not in seen:
            seen.add(a)
            mine[b].append(faces[a])
    return [(names[b], srcs[b], f[0] if len(f) == 1 else polygons(shapely.coverage_union_all(np.array(f, dtype=object)))) for b, f in mine.items()], net


def lines_of(net, coast, landp, doc, traced):
    """Inland borders only: 1 documented, 2 traced finely but with no source given, 0 approximate."""
    xy, idx = shapely.get_coordinates(shapely.get_parts(net), return_index=True)
    same = idx[:-1] == idx[1:]
    a, b = xy[:-1][same], xy[1:][same]
    if not len(a):
        return []
    mid = shapely.points((a + b) / 2)
    ok = shapely.contains(landp, mid)
    if coast is not None:
        near = np.zeros(len(mid), bool)
        near[np.unique(coast.query(mid, predicate="dwithin", distance=1.5 * GRID)[0])] = True
        ok &= ~near
    sure = np.zeros(len(mid), bool)
    if doc is not None:
        sure[np.unique(doc.query(mid, predicate="dwithin", distance=0.006)[0])] = True
    kind = np.where(sure, 1, 0)
    if traced is not None:
        fine = np.zeros(len(mid), bool)
        fine[np.unique(traced.query(mid, predicate="dwithin", distance=0.006)[0])] = True
        kind[fine & ~sure] = 2
    out = []
    for cls in (1, 2, 0):
        m = ok & (kind == cls)
        if m.any():
            seg = shapely.linestrings(np.stack([a[m], b[m]], axis=1))
            out += [(cls, l) for l in shapely.get_parts(shapely.line_merge(shapely.multilinestrings([seg])[0]))]
    return out


def tile(xy):
    x, y = xy
    G["inside"], G["coarse"] = G.get("inside", {}), G.get("coarse", {})
    core = shapely.box(x, y, x + SIDE, y + SIDE)
    big = shapely.box(x - EDGE, y - EDGE, x + SIDE + EDGE, y + SIDE + EDGE)
    li = G["landtree"].query(big, predicate="intersects")
    land = polygons(meet(u(list(G["land"][li])), big)) if len(li) else None
    if land is None or meet(land, core).is_empty:
        return []
    k = max(math.cos(math.radians(y + SIDE / 2)), 0.15)
    S = [G["shapes"][i] for i in G["tree"].query(big, predicate="intersects")]
    cut, act = {}, []
    for s in S:
        g = polygons(meet(s["geom"], big))
        if g is not None and not g.is_empty:
            cut[s["id"]] = g
            act.append(s)
    if not act:
        return []
    shapely.prepare(land)
    coast = shapely.STRtree(_segments(shapely.boundary(land)))
    frame = shapely.boundary(big)   # where the square was cut is not a shore
    shore = coast.geometries[~shapely.dwithin(coast.geometries, frame, GRID / 2)] if len(coast.geometries) else coast.geometries
    shore = shapely.STRtree(shore)
    drawn = {}
    years = sorted({FIRST, CS, LAST + 1} | {v for s in act for v in (s["f"], s["t"] + 1) if FIRST < v <= LAST})
    memo, parts, rows, open_ = {}, {}, [], {}
    surveyed = meet_lines(G["surveyed"], big)

    def run(kind, key, geom, a, b):
        o = open_.get((kind, key))
        if o and o[3] == a - 1:
            o[3] = b
        else:
            o = [kind, geom, a, b, key]
            open_[(kind, key)] = o
            rows.append(o)

    for a, b in zip(years, years[1:]):
        modern = a >= CS
        on = [s for s in act if s["f"] <= a <= s["t"] and (modern or s["src"] != "cshapes")]
        if not on:
            continue
        key = (modern, a >= 1500, tuple(s["id"] for s in on))
        if key not in memo:
            got = arrange(on, cut, land, modern, k, parts)
            if not got:
                memo[key] = ([], [])
            else:
                faces, net = got
                docs = [("cshapes", surveyed)] if modern else [(s["id"], s["doc"]) for s in on if s["src"] == "ohm" and s["doc"] is not None and s["f"] >= 1500]
                segs = [once(parts, ("doc", i), lambda: _segments(meet_lines(d, big))) for i, d in docs if not d.is_empty]
                segs = np.concatenate(segs) if segs else []
                doc = shapely.STRtree(segs) if len(segs) else None
                fine = [once(parts, ("traced", s["id"]), lambda: _segments(shapely.boundary(cut[s["id"]]))) for s in on if s["src"] == "ohm" and s["f"] >= 1500]
                fine = np.concatenate(fine) if fine else []
                ls = []
                for cls, l in lines_of(net, coast, land, doc, shapely.STRtree(fine) if len(fine) else None):
                    for q in shapely.get_parts(shapely.intersection(l, core)):
                        if q.geom_type == "LineString" and q.length > 0:
                            ls.append((cls, shapely.normalize(q)))
                fs = []
                for n, src, g in faces:
                    if g is None:
                        continue
                    real = meet(g, core)
                    if real.is_empty or real.area == 0:
                        continue
                    w = shapely.to_wkb(g)
                    if w not in drawn:
                        d = real
                        shorebits = shore.query(g, predicate="dwithin", distance=2 * GRID)
                        if len(shorebits) and d is not None:   # out to sea from its own stretch of coast only
                            band = shapely.buffer(shapely.simplify(shapely.line_merge(shapely.multilinestrings([shore.geometries[shorebits]])[0]), SEA / 5), SEA, quad_segs=1)
                            d = polygons(meet(shapely.union(g, minus(band, land), grid_size=GRID), core))
                        drawn[w] = (shapely.to_wkb(d), float(km2(real)))
                    fs.append((n, src, *drawn[w]))
                memo[key] = (fs, ls)
        fs, ls = memo[key]
        for n, src, d, area in fs:
            run("face", (n, src, d), area, a, b - 1)
        for cls, l in ls:
            run("line", (cls, shapely.to_wkb(l)), None, a, b - 1)
    return rows


def meet_lines(d, big):
    return shapely.intersection(d, big)


def _segments(g):
    xy, idx = shapely.get_coordinates(shapely.get_parts(g), return_index=True)
    same = idx[:-1] == idx[1:]
    return shapely.linestrings(np.stack([xy[:-1][same], xy[1:][same]], axis=1)) if same.any() else np.array([], dtype=object)


def load():
    c = pickle.load(open(WORK / "chosen.pkl", "rb"))
    G["wd"] = json.loads((WORK / "wikidata.json").read_text())
    G["surveyed"] = c["surveyed"]
    shapes = c["cshapes"] + c["ohm"] + [s for s in c["clio"]]
    G["shapes"] = [s for s in shapes if s["t"] >= FIRST and s["f"] <= LAST]
    G["tree"] = shapely.STRtree([s["geom"] for s in G["shapes"]])
    land = []
    for n in ("land", "minor_islands"):
        for f in json.loads((SRC / f"ne/{n}.geojson").read_text())["features"]:
            land.append(shapely.geometry.shape(f["geometry"]))
    ps = shapely.get_parts(np.array(land, dtype=object))
    ps = ps[shapely.bounds(ps)[:, 3] > -60]
    ps = shapely.get_parts(np.array([snap(shapely.simplify(p, 0.004)) for p in ps], dtype=object))
    ps = np.array([p for p in ps if p.geom_type == "Polygon" and p.area > 1e-5], dtype=object)
    G["land"], G["landtree"] = ps, shapely.STRtree(ps)


def timed(xy):
    t = time.time()
    try:
        r = tile(xy)
    except Exception as e:
        raise RuntimeError(f"square {xy}: {e!r}") from e
    return xy, r, time.time() - t


def main():
    load()
    keep = WORK / "tiles"
    keep.mkdir(exist_ok=True)
    fresh = max((WORK / "chosen.pkl").stat().st_mtime, Path(__file__).stat().st_mtime)
    todo = [(x, y) for y in range(-60, 85, SIDE) for x in range(-180, 180, SIDE)]
    if len(sys.argv) > 1:
        todo = [tuple(map(int, a.split(","))) for a in sys.argv[1:]]
    have = [t for t in todo if (keep / f"{t[0]}_{t[1]}.pkl").exists() and (keep / f"{t[0]}_{t[1]}.pkl").stat().st_mtime > fresh]
    todo = sorted(set(todo) - set(have), key=lambda t: -len(G["tree"].query(shapely.box(t[0], t[1], t[0] + SIDE, t[1] + SIDE))))
    print(f"{len(have)} squares already done, {len(todo)} to do", flush=True)
    t0, done = time.time(), 0
    with Pool(4) as pool:
        for xy, rows, dt in pool.imap_unordered(timed, todo, chunksize=1):
            (keep / f"{xy[0]}_{xy[1]}.pkl").write_bytes(pickle.dumps(rows))
            done += 1
            if done % 50 == 0 or len(todo) < 20:
                print(f"{done}/{len(todo)}  last {xy} {len(rows)} rows {dt:.0f}s  total {time.time() - t0:.0f}s", flush=True)
    print("squares done", flush=True)


if __name__ == "__main__":
    main()
