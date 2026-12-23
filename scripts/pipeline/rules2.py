"""More rules that settle one source against another. Called by rules.py.

Each takes ground from one record and gives it to another that a source names.
None of them knows a place by name.
"""
import collections, json, re
import numpy as np
import shapely
from common import LAST, ROOT, km2
from sources import GRID, polygons

BRIEF = 10     # years; ground held for less than this between two others is one look of Cliopatria's
EDGE = 0.25    # degrees; nearer than this to an outline is its rough edge, not a disagreement
SMALL = 0.02   # square degrees


def part(g, h):
    g, h = polygons(shapely.make_valid(g)), polygons(shapely.make_valid(h))
    got = polygons(shapely.intersection(g, h, grid_size=GRID)) if g is not None and h is not None else None
    return got if got is not None and got.area > SMALL else None


def index(ks):
    return shapely.STRtree([k["c"] for k in ks])


def on(ks, tree, g, y):
    return [ks[i] for i in tree.query(g, predicate="intersects") if ks[i]["f"] <= y <= ks[i]["t"]]


def before_it_existed(clio, years_of, coarse, note):
    """A state drawn before the year it was founded: until then the ground stays with whoever held it."""
    tree, add, n = index(clio), [], 0
    for s in clio:
        a, b = years_of(s["qid"])
        if a is None or not s["f"] < a <= s["f"] + BRIEF or (b is not None and b < a):
            continue
        upto = min(a - 1, s["t"])
        was = [k for k in on(clio, tree, s["c"], s["f"] - 1) if k["name"] != s["name"]]
        was = [k for k in was if not (years_of(k["qid"])[1] is not None and years_of(k["qid"])[1] <= s["f"])]
        gave = 0
        for k in was:
            g = part(s["geom"], k["geom"])
            if g is not None:
                n += 1
                gave += g.area
                add.append(dict(k, id=f"{k['id']}b{n}", f=s["f"], t=upto, geom=g, c=coarse(g), early=True))
        if gave > 0.5 * s["geom"].area:
            note["drawn before it was founded, ground left with the holder before"].append((s["name"], s["f"], a, sorted({k["name"] for k in was})[:4]))
            s["f"] = a
    return [s for s in clio + add if s["f"] <= s["t"]]


def founded_inside(clio, years_of, look, note):
    """A state first drawn long after its founding, on ground one other state is shown holding all that time."""
    tree, first, add = index(clio), {}, []
    for s in clio:
        key = (s["name"], s["qid"])
        first[key] = min(first.get(key, 9999), s["f"])
    for n, s in enumerate(clio):
        a, _ = years_of(s["qid"])
        if a is None or s["f"] != first[(s["name"], s["qid"])] or not BRIEF < s["f"] - a <= look:
            continue
        names = None
        for y in sorted({a, s["f"] - 1, *range(a, s["f"], 5)}):
            by = collections.defaultdict(float)
            for k in on(clio, tree, s["c"], y):
                by[k["name"]] += shapely.intersection(k["c"], s["c"]).area
            now = {m for m, v in by.items() if v > 0.5 * s["c"].area}
            names = now if names is None else names & now
        if names:
            add.append(dict(s, id=f"{s['id']}i{n}", f=a, t=s["f"] - 1, early=True, whole=s["whole"] or sorted(names)[0]))
            note["founded inside another state, shown from its recorded year"].append((s["name"], s["f"], a, sorted(names)[0]))
    return clio + add


def held_for_a_moment(clio, ohm, coarse, note):
    """Ground a state holds for one look only, outside the outline the second source gives
    that state in the same years, stays with whoever held it before.
    """
    tree, add, n = index(clio), [], 0
    lines = collections.defaultdict(list)
    for o in ohm:
        if o["qid"]:
            lines[o["qid"]].append(o)
    for s in clio:
        if s["t"] - s["f"] >= BRIEF or s["qid"] not in lines:
            continue
        there = [o for o in lines[s["qid"]] if o["f"] <= s["t"] and o["t"] >= s["f"]]
        if not there or min(o["f"] for o in there) > s["f"] + 2 or max(o["t"] for o in there) < s["t"] - 2:
            continue
        out = shapely.difference(s["c"], shapely.buffer(shapely.union_all([coarse(o["geom"]) for o in there]), EDGE))
        if out.area < SMALL:
            continue
        own = [k["c"] for y in (s["f"] - 1, s["t"] + 1) for k in on(clio, tree, out, y) if k["name"] == s["name"]]
        if own:
            out = shapely.difference(out, shapely.buffer(shapely.union_all(own), EDGE / 2))
        for k in on(clio, tree, out, s["f"] - 1) if out.area >= SMALL else ():
            if k["name"] == s["name"]:
                continue
            g = part(shapely.buffer(out, EDGE), shapely.intersection(k["geom"], s["geom"], grid_size=GRID))
            if g is not None:
                n += 1
                add.append(dict(k, id=f"{k['id']}m{n}", f=s["f"], t=s["t"], geom=g, c=coarse(g), early=True))
                note["held for one look only, and not in the second source"].append((s["name"], s["f"], s["t"], k["name"], round(float(km2(g)))))
    return clio + add


def colonies(clio, ohm, refused, coarse, note):
    """A colony the second source names, on ground Cliopatria files under its empire as a whole."""
    tree, add, n = index(clio), [], 0
    plain = lambda x: re.sub(r"[^a-z ]", "", (x or "").lower()).strip()
    for o in refused:
        lord = plain(o["tags"].get("colony_of") or o["tags"].get("dependency_of"))
        if not lord.endswith("empire"):
            continue
        c, got = coarse(o["geom"]), 0
        for i in tree.query(c, predicate="intersects"):
            k = clio[i]
            if k["f"] > o["t"] or k["t"] < o["f"] or lord not in (plain(k["whole"]), plain(k["name"])):
                continue
            g = part(k["geom"], o["geom"])
            if g is None or g.area > 0.8 * k["geom"].area:
                continue
            n += 1
            got += 1
            add.append(dict(k, id=f"{k['id']}c{n}", name=o["label"], qid=o["qid"], wp=o["wp"], whole=k["whole"] or k["name"], f=max(k["f"], o["f"]), t=min(k["t"], o["t"]), geom=g, c=coarse(g), early=True))
        if got:
            note["colony named where its empire held the ground"].append((o["label"], o["f"], o["t"], lord))
    return clio + add


def same_colony(cs, years_of, note):
    """CShapes uses today's name when nothing else fits. The same colony has a name of its own just before or after."""
    by = collections.defaultdict(list)
    for s in cs:
        by[str(s["code"])].append(s)
    for ss in by.values():
        ss.sort(key=lambda s: s["f"])
        for i, s in enumerate(ss):
            if s["key"] or s["status"] == "independent":
                continue
            for o in (ss[i + 1] if i + 1 < len(ss) else None, ss[i - 1] if i else None):
                if not o or not o["key"] or o["status"] == "independent" or min(abs(o["f"] - s["t"]), abs(s["f"] - o["t"])) > 1:
                    continue
                a, b = years_of(o["qid"])
                if a is None or b is None or a > s["f"] or b < s["t"]:
                    continue     # only a name recorded as in use through all these years
                note["colony keeps the name it has next door in time"].append((s["name"], s["f"], s["t"], o["name"]))
                s.update({x: o[x] for x in ("name", "qid", "wp", "key")})
                break


def occupied(cs, clio, coarse, note):
    """CShapes draws a country at war whole. Where Cliopatria shows an occupier, and the
    occupation is one the check already lists, the occupier is drawn: borders show control.
    """
    caps = {}
    for state, _, lng, lat, a, b in json.loads((ROOT / "facts/gleditsch-ward.json").read_text())["capitals"]:
        caps.setdefault(state, []).append((lng, lat))
    tree, add, n = index(clio), [], 0
    for w in json.loads((ROOT / "facts/occupations.json").read_text())["list"]:
        if not w.get("holder"):
            continue
        for at in caps.get(w["state"], []):
            for s in cs:
                if s["status"] != "independent" or s["f"] > w["to"] or s["t"] < w["from"] or not shapely.contains(s["geom"], shapely.Point(at)) or s["name"].startswith(w["holder"]):
                    continue
                for i in tree.query(coarse(s["geom"]), predicate="intersects"):
                    k = clio[i]
                    a, b = max(k["f"], s["f"], w["from"]), min(k["t"], s["t"], w["to"])
                    if a > b or not k["name"].startswith(w["holder"]):
                        continue
                    g = part(k["geom"], s["geom"])
                    if g is not None:
                        n += 1
                        add.append(dict(s, id=f"{s['id']}w{n}", base=f"w{n}", key=(k["name"], k["qid"], k["whole"], k["wp"]), name=k["name"], qid=k["qid"], wp=k["wp"], whole=k["whole"], f=a, t=b, geom=g))
                        note["occupied, and drawn as held by the occupier"].append((s["name"], a, b, k["name"], round(float(km2(g)))))
    return cs + add
