"""More rules that settle one source against another. Called by rules.py.

Each takes ground from one record and gives it to another that a source names.
None of them knows a place by name.
"""
import collections, json, re
import numpy as np
import shapely
from common import LAST, ROOT, from_hist, km2
from sources import GRID, polygons

CS = 1886      # first year CShapes covers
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


def held_for_a_moment(clio, ohm, coarse, note):
    """Ground a state holds for one look only, outside the outline the second source gives
    that state in the same years, stays with its holder if the same holder is there before and after.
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
            back = [x["c"] for x in on(clio, tree, out, s["t"] + 1) if x["name"] == k["name"]]
            if k["name"] == s["name"] or not back:
                continue
            g = part(shapely.intersection(shapely.buffer(out, EDGE), shapely.buffer(shapely.union_all(back), EDGE / 2)), shapely.intersection(k["geom"], s["geom"], grid_size=GRID))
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
            add.append(dict(k, id=f"{k['id']}c{n}", name=o["label"], qid=o["qid"], wp=o["wp"], whole=k["name"] if k.get("fix") else k["whole"] or k["name"], f=max(k["f"], o["f"]), t=min(k["t"], o["t"]), geom=g, c=coarse(g), early=True))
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


def occupied(cs, clio, years_of, coarse, note):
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
                since = years_of(s["qid"])[0]
                if since is not None and since >= w["from"]:
                    continue     # already drawn under the name the occupiers gave it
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


WHOSE = {"Soviet": "Union of Soviet", "American": "United States", "British": "British", "French": "French"}


def zones(held, clio, wd, years_of, coarse, note):
    """An occupied zone is not the occupier's own land. `held` are the zones CShapes marks;
    Cliopatria draws each occupier's part; Wikidata has the zone's name and dates, and the
    state it replaced, which has to be the one on that ground the year before.
    """
    named = [(w["label"], w["wp"], q, {s["v"]["id"] for s in w["claims"].get("P1365", []) if s["v"]}) for q, w in wd.items() if w.get("zone") and w.get("label")]
    tree = index(clio)
    out = []
    for s in held:
        for k in clio:
            a, b = max(s["f"], k["f"]), min(s["t"], k["t"])
            if k.get("fix") is not None or a > b or not shapely.intersects(k["geom"], s["geom"]):
                continue
            was = {x["qid"] for x in on(clio, tree, coarse(s["geom"]), s["f"] - 1) if x["qid"]}
            for label, wp, q, old in named:
                since, until = years_of(q)
                who = WHOSE.get(label.split()[0])
                if not who or not k["name"].startswith(who) or since is None or since > a or (until is not None and until < b):
                    continue
                if not old & was:
                    continue
                g = part(k["geom"], s["geom"])
                if g is not None:
                    out.append(dict(k, id=f"zone{len(out)}", name=wp or label, wp=wp, qid=q, whole=k["name"], f=a, t=b, geom=g, c=coarse(g), early=True, fix=3))
                    note["occupied zone shown under its own name"].append((wp or label, a, b, k["name"], round(float(km2(g)))))
                break
    # where the occupiers ran two zones together, each zone that its record says still existed keeps its ground
    done = []
    for r in sorted(out, key=lambda r: r["f"]):
        for z in [d for d in done if d["f"] <= r["f"] - 1 <= d["t"] and d["qid"] != r["qid"]]:
            until = years_of(z["qid"])[1]
            g = part(r["geom"], z["geom"]) if until is None or until >= r["t"] else None
            if g is None or km2(g) < 100:
                continue
            done.append(dict(z, id=f"zone{len(out) + len(done)}", f=r["f"], t=r["t"], geom=g, c=coarse(g)))
            note["zone kept apart, because its record says it still existed"].append((z["name"], r["f"], r["t"], r["name"], round(float(km2(g)))))
            r["geom"] = polygons(shapely.difference(r["geom"], g))
            r["c"] = coarse(r["geom"])
        done.append(r)
    return done


def kept_fixes(before, cs, wd, coarse, note):
    """The few old corrections that no source can replace: facts/border-fixes.json, entries marked keep.

    They use Cliopatria's own shapes, as it drew them before any rule (`before`).
    Up to 1885 they join Cliopatria's shapes; from 1886 they lie over CShapes.
    """
    fixes = json.loads((ROOT / "facts/border-fixes.json").read_text())
    named = collections.defaultdict(list)
    for k in before:
        named[k["name"]].append(k)
    ids = {w["wp"]: q for q, w in wd.items() if w.get("wp")}
    tree, early, late, n = shapely.STRtree([k["c"] for k in before]), [], [], 0

    def shape(name, y):
        ks = [k for k in named[name] if k["f"] <= y <= k["t"]]
        return ks[0]

    def add(x, rank, k, g, a, b):
        nonlocal n
        g = polygons(shapely.make_valid(g))
        if g is None or a > b:
            return
        n += 1
        name, wp = x.get("as") or x["name"], x.get("wp") or k["wp"]
        whole = x["whole"].strip("()") if "whole" in x else k["whole"] if "as" not in x or k["whole"] == "British Empire" and rank == 1 else None
        new = dict(k, id=f"fix{n}", name=name, wp=wp, qid=ids.get(wp, k["qid"] if "as" not in x else None), whole=whole or None, geom=g, c=coarse(g), early=True, fix=rank)
        if a < CS:
            early.append(dict(new, f=a, t=min(b, CS - 1)))
        alone = set(range(max(a, CS), b + 1))     # years in which CShapes draws nobody there
        for s in cs:
            f, t = max(a, CS, s["f"]), min(b, s["t"])
            if f <= t and s["status"] == "independent" and shapely.contains(s["geom"], shapely.point_on_surface(g)):
                n += 1
                late.append(dict(s, id=f"fix{n}", base=f"fix{n}", key=(name, new["qid"], new["whole"], wp), name=name, qid=new["qid"], wp=wp, whole=new["whole"], f=f, t=t, geom=g))
                alone -= set(range(f, t + 1))
        for y in sorted(alone):
            early.append(dict(new, id=f"fix{n}y{y}", f=y, t=y))
        note["old correction still used, because no source settles it"].append((name, a, b, x["why"], round(float(km2(g)))))

    for x in fixes["borrow"]:
        if not x.get("keep"):
            continue
        a, b, k = from_hist(x["from"]), from_hist(x["to"]), shape(x["name"], from_hist(x["shape"]))
        g = shapely.intersection(k["geom"], shapely.box(*x["box"])) if x.get("box") else k["geom"]
        if not x.get("under"):
            add(x, 0, k, g, a, b)
            continue
        there = [before[i] for i in tree.query(g, predicate="intersects")]     # only where Cliopatria turns blank
        held = [t["geom"] for t in there if t["f"] <= a - 1 <= t["t"]]
        g = shapely.intersection(g, shapely.union_all(held))
        cuts = sorted({a, b + 1} | {y for t in there for y in (t["f"], t["t"] + 1) if a < y <= b})
        for f, t in zip(cuts, cuts[1:]):
            full = [t_["geom"] for t_ in there if t_["f"] <= f <= t_["t"]]
            left = shapely.difference(g, shapely.union_all(full)) if full else g
            add(x, 0, k, shapely.buffer(shapely.buffer(left, -EDGE / 5), EDGE / 5), f, t - 1)
    for x in fixes["carve"]:
        if not x.get("keep"):
            continue
        a, b = from_hist(x["from"]), from_hist(x["to"])
        mask = shapely.Polygon(x["outline"]) if x.get("outline") else shape(x["inside"]["name"], from_hist(x["inside"]["shape"]))["geom"]
        if x.get("box"):
            mask = shapely.intersection(mask, shapely.box(*x["box"]))
        for k in named[x["name"]]:
            if k["f"] <= b and k["t"] >= a:
                add(x, 1, k, shapely.intersection(k["geom"], mask), max(a, k["f"]), min(b, k["t"]))
    for x in fixes["rename"]:
        if not x.get("keep"):
            continue
        a, b = from_hist(x.get("from", -9999)), from_hist(x.get("to", LAST))
        for k in named[x["name"]]:
            if k["f"] <= b and k["t"] >= a:
                g = k["geom"]
                if x.get("at"):
                    near = [p for p in shapely.get_parts(g) if shapely.dwithin(p, shapely.Point(x["at"]), x.get("within", 0.05))]
                    if not near:
                        continue
                    g = shapely.union_all(near)
                add(x, 2, k, g, max(a, k["f"]), min(b, k["t"]))
    return early, late
