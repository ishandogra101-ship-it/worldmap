"""What a state on the map is called.

A piece of the map from OpenHistoricalMap used to take the title of its Wikidata
item. That title is sometimes an article about a time or an event: "history of the
Philippines (1565-1898)", "settlement of Iceland". The map's own source then has
the name itself: "Spanish Philippines". Nothing here is a list of names; each rule
finds its own cases, and a name nothing better is known for stays as it is.

  .cache/venv/bin/python scripts/pipeline/names.py     put the names right in the published borders

publish.py asks the same rules, so a full rebuild gives the same names.
"""
import collections, json, re, unicodedata
from common import ROOT, iso, ohm_tags

def readable(name):
    """Written in our letters all through."""
    return any(c.isalpha() for c in name) and all(unicodedata.name(c, "").startswith("LATIN") for c in name if c.isalpha())


def small(name):
    """Begins like a word and not like a name. "al-Andalus" is a name."""
    return name[0].islower() and not name.startswith("al-")


def odd(name):
    """Whether it tells of a time, or of something that happened, and not of a state."""
    return not readable(name) or small(name) or bool(re.search(
        r"^(history|settlement|conquest|colonization) of\b|\b(occupation|period) of\b|\brule in\b|\bin the .* era$|\bof the .* period$|\boccupation$|\bpeople$", name, re.I))


def place_first(name):
    """"Australian occupation of German New Guinea" is a thing that happened to German New Guinea."""
    for rule, to in ((r"^(.+ occupation) of (?:the )?(.+)$", r"\2 (\1)"), (r"^(.+ Period) of (?:the )?(.+)$", r"\2 (\1)"), (r"^(.+) of the (.+ Period)$", r"\1 (\2)"), (r"^(settlement|colonization) of (?:the )?(.+)$", r"\2 (\1)")):
        if re.match(rule, name):
            new = re.sub(rule, to, name)
            return new[0].upper() + new[1:]
    return name


def from_tags(t):
    """The English name on the source's own record, or without one its name in some other language in our letters."""
    first = [t.get("name:en"), t.get("name")]
    rest = [v for k, v in sorted(t.items()) if re.fullmatch(r"name:[a-z]{2,3}", k)]
    for n in first + (rest if not any(n and readable(n) for n in first) else []):
        if n and readable(n) and not small(n):
            return n
    return None


def proper(name, article, tags):
    """The name to show for a state that is called `name`, or the same name when nothing is wrong with it."""
    if not odd(name):
        return name
    own = next((n for n in map(from_tags, tags) if n), None)
    turned = place_first(name)
    best = turned if own is None or turned != name and re.match(r"settlement|colonization", name) else place_first(own)
    if odd(best) and article and not odd(article) and not re.match(r"History of", article):
        best = article                              # a word like "occupation" left at the end: its article knows the state
    return best if readable(best) and not small(best) else name


def realm_for(tag, realms):
    """The source files some states under "hre" or "spanish": the one power on the map that this can mean, or None."""
    word = tag.lower()
    fits = [r for r in realms if r != tag and (word in r.lower().split() or word == "".join(w[0] for w in r.lower().split()))]
    first = [r for r in fits if r.lower().startswith(word) and r.endswith("Empire")]
    fits = first or fits
    return fits[0] if len(fits) == 1 else None


def in_force(at, a, b):
    """The state OpenHistoricalMap has around a place for the whole of these years, by its dates and its box."""
    held = collections.Counter()
    for e in ohm_tags():
        t, q = e["tags"], e.get("bounds")
        f, z = iso(t.get("start_date")), iso(t.get("end_date"))
        if not q or f is None or z is None or not q["minlat"] <= at[1] <= q["maxlat"]:
            continue
        wide = (q["maxlon"] - q["minlon"]) % 360        # a box can go past 180 degrees
        if (at[0] - q["minlon"]) % 360 > wide:
            continue
        for y in range(a, b + 1):
            if f[0] <= y <= z[0] and z != (y, 1, 1):
                held[(from_tags(t), y)] = max(held[(from_tags(t), y)], wide * (q["maxlat"] - q["minlat"]))
    names = {n for n, _ in held if n and all((n, y) in held for y in range(a, b + 1))}
    return max(names, key=lambda n: min(held[(n, y)] for y in range(a, b + 1)), default=None)


SEATS = json.loads((ROOT / "facts/rival-governments.json").read_text())


def fix(props):
    """Puts the names of every record right, in place. Returns what changed: {old: {new}}."""
    tags, changed = {e["id"]: e["tags"] for e in ohm_tags()}, collections.defaultdict(set)
    of, wp = collections.defaultdict(set), {}
    for p in props:
        if p.get("O"):
            of[p["NAME"]].add(p["O"])
        wp.setdefault(p["NAME"], p.get("WP"))
    new = {n: proper(n, wp[n], [tags[o] for o in sorted(of[n]) if o in tags]) for n in wp}
    seats = {x["name"]: x for x in SEATS["list"]}
    for n in wp:
        rows = [p for p in props if p["NAME"] == n]
        a, b = min(p["FROM"] for p in rows), max(p["TO"] for p in rows)
        if n in seats:
            new[n] = in_force(seats[n]["seat"], a, b) or new[n]
            wp[n] = None
    # "empire" on a record of OpenHistoricalMap is a word to sort by and not always a name
    loose = {p["SUBJECTO"] for p in props if p.get("O") and tags.get(p["O"], {}).get("empire") == p["SUBJECTO"] and " " not in p["SUBJECTO"]} - set(wp)
    realms = collections.defaultdict(set)
    for p in props:
        if p["SUBJECTO"] not in loose:
            realms[p["SUBJECTO"]].add((p["FROM"], p["TO"]))
    for p in props:
        n, s = p["NAME"], p["SUBJECTO"]
        if new.get(n, n) != n:
            changed[n].add(new[n])
            p["NAME"] = new[n]
            if wp[n] is None and p.get("WP"):
                p["WP"] = new[n]
        if s == n:
            p["SUBJECTO"] = p["NAME"]
        elif s in new:
            p["SUBJECTO"] = new[s]
        elif s in loose:
            here = [r for r, ys in realms.items() if any(f <= p["TO"] and p["FROM"] <= t for f, t in ys)]
            p["SUBJECTO"] = realm_for(s, here) or p["NAME"]
            changed[s].add(p["SUBJECTO"])
    return changed


def land(changed):
    """extent.json again, from the areas the last full build measured, under the new names."""
    import os, pickle
    import publish
    from common import WORK
    from compose import G, name_of
    chosen = pickle.load(open(WORK / "chosen.pkl", "rb"))
    G["wd"] = json.loads((WORK / "wikidata.json").read_text())
    faces = collections.defaultdict(list)
    for f in sorted((WORK / "tiles").glob("*.pkl")):
        for kind, area, a, b, key in pickle.loads(f.read_bytes()):
            if kind == "face":
                faces[key[0]].append((a, b, area))
    records = collections.defaultdict(list)
    for s in chosen["ohm"]:
        records[name_of(s)[0]].append((s["f"], s["t"], s["id"][1:].split(".")[0]))
    rows = []
    for (name, realm, wp), xs in faces.items():
        for a, b, ids in publish.runs(xs):
            for x, y, owner in publish.owner_names(name, realm, a, b):
                r = sorted({i for f, t, i in records[name] if f <= y and t >= x}, key=int)
                rows.append((x, y, dict(NAME=name, SUBJECTO=owner, FROM=x, TO=y, WP=wp, **({"O": int(r[0])} if r else {})), sum(xs[i][2] for i in ids)))
    if changed:
        fix([r[2] for r in rows])
    held = dict(parts=collections.defaultdict(list), wholes=collections.defaultdict(list))
    for a, b, p, area in rows:
        held["parts"][p["NAME"]].append((a, b, area))
        held["wholes"][p["SUBJECTO"]].append((a, b, area))
    publish.extents(held)


def main():
    files = {f: json.loads(f.read_text()) for f in sorted((ROOT / "public/data/borders").glob("era_*.json"))}
    every = [g["properties"] for t in files.values() for g in t["objects"]["b"]["geometries"]]
    changed = fix(every)
    for old, now in sorted(changed.items()):
        print(f"  {old}  ->  {', '.join(sorted(now))}")
    for f, t in files.items():
        f.write_text(json.dumps(t, ensure_ascii=False, separators=(",", ":")))
    land(True)


if __name__ == "__main__":
    main()
