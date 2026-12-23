"""Does the new map still need facts/border-fixes.json?

Each old correction said "in these years, this place is that state". This asks
the new map the same question, at points taken from the source's own outline of
that state. It changes nothing. It only says which corrections the rules have
made unnecessary and which they have not.
"""
import collections, json, re, sys
import numpy as np
import shapely
from common import ROOT, WORK, clio_leaves, from_hist

STOP = {"the", "of", "republic", "kingdom", "empire", "dominion", "colony", "state", "federal", "democratic", "people's", "socialist", "islamic", "union", "dynasty", "province", "crown", "sultanate",
        "emirate", "united", "protectorate", "mandatory", "colonial", "british", "french", "spanish", "portuguese", "dutch", "german", "italian", "belgian", "khedivate", "third", "first", "second", "fourth", "fifth", "and", "arab", "north", "south", "east", "west"}


def words(s):
    w = set(re.findall(r"[a-zà-ÿ']+", s.lower().replace("ottoman turkey", "ottoman")))
    return (w - STOP) or w


def load():
    eras = {}
    for f in sorted((ROOT / "public/data/borders").glob("era_??.json")):
        t = json.loads(f.read_text())
        sx, sy = t["transform"]["scale"]
        tx, ty = t["transform"]["translate"]
        arcs = [np.cumsum(np.array(a), axis=0) * [sx, sy] + [tx, ty] for a in t["arcs"]]

        def ring(r):
            return np.concatenate([(arcs[i] if i >= 0 else arcs[~i][::-1])[0 if n == 0 else 1:] for n, i in enumerate(r)])
        out = []
        for g in t["objects"]["b"]["geometries"]:
            if not g.get("arcs"):
                continue
            ps = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
            out.append((g["properties"], shapely.make_valid(shapely.multipolygons([shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in ps]))))
        eras[f.name] = out
    man = json.loads((ROOT / "public/data/borders/manifest.json").read_text())

    def at(y):
        row = max((r for r in man if r["year"] <= y), key=lambda r: r["year"])
        return [(p, g) for p, g in eras[row["file"].split("/")[1].split("#")[0]] if p["FROM"] <= y <= p["TO"]]
    return at


def main():
    fixes = json.loads((ROOT / "facts/border-fixes.json").read_text())
    raw = collections.defaultdict(list)
    for f in clio_leaves():
        p = f["properties"]
        raw[p["Name"]].append((p["FromYear"], p["ToYear"], shapely.make_valid(shapely.geometry.shape(f["geometry"]))))
    at = load()

    def shape_of(name, y):
        c = raw.get(name, [])
        return next((g for a, b, g in c if a <= y <= b), None) or (min(c, key=lambda t: min(abs(t[0] - y), abs(t[1] - y)))[2] if c else None)

    def spots(g):
        ps = sorted((p for p in shapely.get_parts(g) if p.geom_type == "Polygon"), key=lambda p: -p.area)
        return [shapely.point_on_surface(p) for p in ps[:3]]

    rows = []
    for kind in ("borrow", "rename", "carve", "memberOf"):
        for x in fixes[kind]:
            want = x.get("as") or x["name"]
            a, b = x.get("from"), x.get("to")
            own = raw.get(x["name"], [])
            a = a if a is not None else min((r[0] for r in own), default=1900)
            b = b if b is not None else max((r[1] for r in own), default=2024)
            if x.get("inside"):
                g = shape_of(x["inside"]["name"], x["inside"]["shape"])
            elif x.get("outline"):
                g = shapely.Polygon(x["outline"])
                base = shape_of(x["name"], a)
                g = shapely.intersection(g, base) if base is not None else g
            elif x.get("at"):
                g = shapely.Point(x["at"])
            else:
                g = shape_of(x["name"], x.get("shape", a))
            if g is None or g.is_empty:
                rows.append((kind, want, a, b, "?", "the old entry no longer matches the source", x["why"]))
                continue
            if x.get("box"):
                g = shapely.intersection(g, shapely.box(*x["box"]))
            pts = [g] if g.geom_type == "Point" else spots(g)
            said = collections.Counter()
            good = n = 0
            for y in sorted({a, (a + b) // 2, b}):
                here = at(y)
                for p in pts[:1]:
                    n += 1
                    h = next((q for q, s in here if shapely.dwithin(s, p, 0.05)), None)
                    label = f"{h['NAME']}" + (f" (part of {h['SUBJECTO']})" if h and h["SUBJECTO"] != h["NAME"] else "") if h else "nobody"
                    said[label] += 1
                    ok = bool(h) and bool(words(want) & words(h["NAME"]))
                    if kind == "memberOf":
                        ok = bool(h) and h["SUBJECTO"] in x["whole"]
                    good += ok
            rows.append((kind, want, a, b, "yes" if good == n else "partly" if good else "no", "; ".join(said), x["why"]))
    c = collections.Counter(r[4] for r in rows)
    print(dict(c))
    (WORK / "old_fixes.json").write_text(json.dumps(rows, ensure_ascii=False, indent=0))
    for r in rows:
        if r[4] != "yes":
            print(" | ".join(map(str, r))[:260])


if __name__ == "__main__":
    main()
