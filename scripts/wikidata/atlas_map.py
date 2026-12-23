"""Asks the finished border map who held a place in a year, the same way a reader would see it."""
import json, pickle, re, unicodedata
from collections import defaultdict
from pathlib import Path
import numpy as np
import shapely

ROOT = Path(__file__).resolve().parents[2]
NEAR = 0.2    # degrees; a capital on the coast can fall just outside a simplified shore


def plain(name):
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def shapes(path):
    t = json.loads(path.read_text())
    s, o = t["transform"]["scale"], t["transform"]["translate"]
    arcs = [np.cumsum(np.array(a, dtype=float), axis=0) * s + o for a in t["arcs"]]

    def ring(ids):
        out = [arcs[i] if i >= 0 else arcs[~i][::-1] for i in ids]
        return np.concatenate([out[0]] + [a[1:] for a in out[1:]])
    for g in t["objects"]["b"]["geometries"]:
        if g["type"] not in ("Polygon", "MultiPolygon"):
            continue
        parts = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
        polys = []
        for p in parts:
            rings = [r for r in map(ring, p) if len(r) >= 4]
            if rings:
                polys.append(shapely.Polygon(rings[0], rings[1:]))
        if polys:
            yield g["properties"], shapely.make_valid(shapely.multipolygons(polys))


class Atlas:
    def __init__(self):
        rows = json.loads((ROOT / "public/data/borders/manifest.json").read_text())
        self.eras = defaultdict(lambda: [10 ** 6, -10 ** 6])
        for r in rows:
            e = self.eras[r["file"].split("#")[0]]
            e[0], e[1] = min(e[0], r["year"]), max(e[1], r["year"])
        self.starts = sorted((a, f) for f, (a, _) in self.eras.items())
        self.open = {}
        self.ids = self.names_to_ids()

    def names_to_ids(self):
        """Which Wikidata items a name on the map stands for."""
        keep = ROOT / "facts/state-ids.json"
        work = ROOT / ".cache/work"
        if (work / "chosen.pkl").exists():
            chosen = pickle.load(open(work / "chosen.pkl", "rb"))
            wd = json.loads((work / "wikidata.json").read_text())
            got = defaultdict(set)
            for s in chosen["cshapes"] + chosen["clio"]:
                got[s["name"]].add(s["qid"])
            for s in chosen["ohm"]:
                if s["match"]:
                    got[s["match"][0]] |= {s["match"][1], s["qid"]}
                else:
                    got[wd.get(s["qid"] or "", {}).get("label") or s["name"]].add(s["qid"])
            table = {n: sorted(q for q in v if q) for n, v in sorted(got.items())}
            keep.write_text(json.dumps(table, ensure_ascii=False, indent=0) + "\n")
        return json.loads(keep.read_text())

    def era(self, year):
        f = next((f for a, f in reversed(self.starts) if a <= year), None)
        if f is None:
            return None
        if f not in self.open:
            rows = list(shapes(ROOT / "public/data" / f))
            geoms = np.array([g for _, g in rows], dtype=object)
            shapely.prepare(geoms)
            self.open[f] = ([p for p, _ in rows], geoms, shapely.STRtree(geoms))
        return self.open[f]

    def holder(self, year, at):
        """(name, overlord) or None."""
        got = self.era(year)
        if not got:
            return None
        props, geoms, tree = got
        pt = shapely.Point(at)
        best = None
        for i in tree.query(pt.buffer(NEAR)):
            p = props[i]
            if p["FROM"] <= year <= p["TO"]:
                d = shapely.distance(geoms[i], pt)
                if d < NEAR and (best is None or d < best[0]):
                    best = (d, p["NAME"], p["SUBJECTO"])
        return best and best[1:]

    def stands_for(self, held):
        """Every id and spelling the holder of a place goes by."""
        ids, names = set(), set()
        for n in held:
            ids |= set(self.ids.get(n, []))
            names.add(plain(n))
        return ids, names
