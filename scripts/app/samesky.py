"""What the "Same Sky" game needs, from the same Wikidata records as the map.

    samesky.py                     public/data/lives.json: everybody a player can name as a guess
    samesky.py rounds              public/data/sky: the 365 rounds that pairs.py chose, a file each, with clues and portraits

A life here is always birth to death. A reign is never used.
"""
import json, math, re, sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/wikidata"))
import rules  # noqa: E402

READ, DATA = ROOT / ".cache/wikidata/read", ROOT / "public/data"
KNOWN = 40       # Wikipedias; fewer and hardly anybody would type the name


def rows(p):
    with open(p) as f:
        for line in f:
            yield json.loads(line)


def clean(d):
    """'English mathematician and physicist (1642–1727)' -> without the years, which would give the answer away."""
    return re.sub(r"\s*\((?:[^()]*\d[^()]*)\)", "", d or "").strip()


def day(c, pid):
    """The full date, if the record gives one: the preferred statement first."""
    for best in (1, 0):
        for s in c.get(pid, []):
            if s[1] == best and isinstance(s[0], list) and s[0][1] >= 11:
                m = re.match(r"([+-])(\d+)-(\d\d)-(\d\d)", s[0][0])
                y = int(m[2]) * (-1 if m[1] == "-" else 1)
                return [y, int(m[3]), int(m[4])]
    return None


def places():
    of = {}
    for r in rows(READ / "linked.jsonl"):
        p = next((s[0] for s in r.get("c", {}).get("P625", []) if isinstance(s[0], list)), None)
        if p:
            of[r["q"]] = (round(p[0], 3), round(p[1], 3), r.get("n"))
    return of


def birthplace(c, of):
    sts = [s for s in c.get("P19", []) if s[0] in of]
    best = [s for s in sts if s[1]] or sts
    if best:
        return of[best[0][0]]
    # a house with no position of its own, but the record says which town it is in
    return next((of[t] for s in c.get("P19", []) if len(s) > 3 for k in ("P276", "P131") for t in s[3].get(k, []) if t in of), None)


def people():
    """Everybody widely known, dead, with dates the record is sure of, and a birthplace on the map."""
    hidden = {r["q"] for r in rows(READ / "family.jsonl")}      # Muhammad and his family
    of, shown = places(), {}
    for f in [DATA / "people.json", *sorted((DATA / "time").glob("[0-9]*.json"))]:
        for e in json.loads(f.read_text()):
            if e.get("kind", "figure") in ("figure", "ruler"):
                shown.setdefault(e["id"].split("#")[0], e)
    for f in sorted(READ.glob("[0-9]*.jsonl")):
        for r in rows(f):
            if r.get("f", 0) < KNOWN or r["q"] in hidden or r["q"] not in shown:
                continue
            c = r["c"]
            b, d = rules.date(c, "P569"), rules.date(c, "P570")
            at = birthplace(c, of)
            if b[0] != "ok" or d[0] != "ok" or not at or rules.how_sure(b[1:], d[1:]).get("vague"):
                continue
            yield r, shown[r["q"]], b[1], d[2], at, bool(rules.how_sure(b[1:], d[1:]))


def pool():
    out = []
    import pairs
    facts, no = json.loads((ROOT / ".cache/sky/facts.json").read_text()), pairs.refused()
    for r, e, b, d, at, about in people():
        what = clean(e.get("description"))
        out.append((r["f"], [r["q"], e["name"], what, b, d, at[0], at[1], at[2], int(about), int("portrait" in e),
                             "ruler" if e.get("kind") == "ruler" else pairs.field(what, facts["did"].get(r["q"], [])) or "", int(pairs.unwelcome(r["q"], e["name"], what, facts, no))]))
    out.sort(key=lambda x: (-x[0], x[1][0]))
    (DATA / "lives.json").write_text(json.dumps([x for _, x in out], ensure_ascii=False, separators=(",", ":")))
    print(len(out), "people to guess from,", (DATA / "lives.json").stat().st_size // 1024, "KB")


def far(a, b):
    p, q = (math.radians(a[1]), math.radians(b[1]))
    h = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))



PLAIN = re.compile(r"\b(Battle|War|Siege|Revolution|Treaty|Congress of|Fall of|Sack of|Expedition|expedition|Independence|Declaration|Olympics|Exposition|Exhibition|World's Fair|eruption|earthquake|[Ff]ire|Great|March|Uprising|Rebellion|Mutiny|Partition|Conquest|Peace|flight|Apollo|Sputnik|Vostok|[Vv]oyage|Berlin Wall|Plague|epidemic|pandemic|Purchase|Tea Party|Gunpowder Plot|[Ff]lood|Schism|Diet of|Union|Edict|Constitution|World Cup|circumnavigation|Gold Rush|Defenestration|Armada|Bastille|Titanic|Penicillin|Rosetta Stone|Normandy landings|Paris Commune|Woodstock|Venus de Milo|Chernobyl)\b")
GRIM = re.compile(r"(?i)massacre|bombing|attack|shooting|genocide|terror|riot|murder|assassinat|execution|crush|hijack|crash|kidnap|suicide|pogrom|offensive|Operation|Blue Star|death of|funeral|coronation|wedding|\bAct\b|^(?:Prelude|Aftermath)")


def events():
    seen = {}
    for f in [DATA / "events.json", *sorted((DATA / "time").glob("[0-9]*.json"))]:
        for e in json.loads(f.read_text()):
            if e.get("kind") == "event" and "lng" in e and "wide" not in e and e["endYear"] - e["startYear"] <= 1 and e["prominence"] >= 45 and not e.get("approx") and not e.get("vague") and e.get("wp") != 0 and PLAIN.search(e["name"]) and not GRIM.search(e["name"]) and not (e["startYear"] >= 1960 and re.search(r"\bWar\b|Battle|Siege", e["name"])):
                seen.setdefault(e["id"], e)
    return list(seen.values())


def lived_through(b, all_, told):
    """Something the stranger was old enough to notice: well known, and less so the further away or the oftener used. Never something named after them."""
    own = [w for w in re.findall(r"\w+", b["name"]) if len(w) > 3]
    best = max((e for e in all_ if gap(b["born"][0], e["startYear"]) >= 8 and e["startYear"] < b["died"][0] and not any(w in e["name"] for w in own)),
               key=lambda e: e["prominence"] - far((e["lng"], e["lat"]), (b["lng"], b["lat"])) / 90 - 7 * told[e["id"]])
    told[best["id"]] += 1
    return [best["name"], best["startYear"], best.get("wp", best["name"])]


def gap(a, b):
    return b - a - (1 if a < 0 < b else 0)


def what_field(p, pairs):
    """'Mathematician and physicist', if the description says no more than that; else the wide field."""
    if p["field"] == "ruler":
        return "Ruled a country"
    t = re.sub(r"^(?:the |an? )?(?:[A-Z][\w-]+[ ,/]+(?:and )?)*(?:born |naturali[sz]ed )?(?=[a-z])", "", p["what"])
    t = re.split(r",? (?:who|known|best|of|in|from|during|that|which|noted|famous|widely)\b", t)[0].strip(" ,;")
    ok = t and not re.search(r"[A-Z\d]", t) and len(t) < 60 and all(w in pairs.FIELD_OF or w[:-1] in pairs.FIELD_OF or w in "and civil rights human political theoretical social military film stage folk religious spiritual opera classical jazz association comic short story romantic landscape portrait modern rock pop television nuclear natural fashion leader independence anti-colonial nationalist".split() for w in re.findall(r"[a-z-]+", t))
    return (t if ok else pairs.SAY[p["field"]]).capitalize()


def maker(t):
    """The name of the maker, without file names, web addresses and loose brackets left over from the page."""
    t = re.sub(r"\(?\s*(?:at )?https?://\S+\s*\)?", "", t)
    t = re.sub(r"^(?:File:)?[\w ,.'-]+\.(?:jpe?g|png|tiff?)\s*:?\s*\*?", "", t)
    t = re.sub(r"\s+([,.;:)])", r"\1", re.sub(r"\(\s+", "(", t)).strip(" ,;:*–-")
    if t.count("(") != t.count(")"): t = re.sub(r"\s*\([^)]*$", "", t) if "(" in t else t.replace(")", "")
    return re.sub(r"\s+(?:deri\w*|deriva\w*)$", "", t).strip(" ,;:") or "Unknown artist"


def rounds():
    """One small file for each round, so that nobody downloads tomorrow's answer, and the pairs that open the app."""
    import pairs
    from PIL import Image
    chosen, pics = json.loads((ROOT / "facts/same-sky.json").read_text()), json.loads((ROOT / ".cache/sky/pics.json").read_text())
    faces = json.loads((ROOT / "facts/same-sky-pictures.json").read_text())["faces"]
    by, happened, told = {p["q"]: p for p in pairs.load()}, events(), Counter()
    used = {r[k] for r in chosen["rounds"] + chosen["openers"] for k in ("shown", "stranger")}
    meet = ROOT / "public/meet"
    meet.mkdir(exist_ok=True)
    for f in meet.glob("*.webp"):
        if f.stem not in used: f.unlink()
    for q in used:
        out = meet / f"{q}.webp"
        if not out.exists() or out.stat().st_mtime < (ROOT / ".cache/sky/pics" / q).stat().st_mtime:
            im = Image.open(ROOT / ".cache/sky/pics" / q).convert("RGB")
            if im.height > im.width * 1.6: im = im.crop((0, 0, im.width, int(im.width * 1.6)))
            im.thumbnail((500, 760)); im.save(out, quality=80, method=6)

    def known(q, stranger=False):
        p, i = by[q], {**pics[q], "by": maker(pics[q]["by"])}
        return dict(id=q, name=p["name"], what=p["what"], born=p["born"], died=p["died"], lng=p["lng"], lat=p["lat"], place=p["place"], wp=p["wp"], pic=[i["by"], i["licence"], i["link"]],
                    **({"face": faces[q]} if q in faces else {}), **({"field": what_field(p, pairs)} if stranger else {}))

    def made(r, game=True):
        a, b = known(r["shown"]), known(r["stranger"], game)
        first, last = sorted((a, b), key=lambda p: p["died"])
        return dict(year=r["year"], shown=a, stranger=b, line=[last["name"], pairs.days(last["born"], first["died"]), first["name"]], **({"event": lived_through(by[r["stranger"]], happened, told)} if game else {}))
    out = DATA / "sky"
    out.mkdir(exist_ok=True)
    for i, r in enumerate(chosen["rounds"], 1):
        (out / f"{i}.json").write_text(json.dumps(made(r), ensure_ascii=False, separators=(",", ":")))
    (ROOT / "src/sky/openers.json").write_text("[\n" + ",\n".join(json.dumps(made(r, False), ensure_ascii=False, separators=(",", ":")) for r in chosen["openers"]) + "\n]\n")
    page = ROOT / "CREDITS.md"
    text = page.read_text()
    lines = sorted(f"- **{by[q]['name']}**: {maker(pics[q]['by'])}, {pics[q]['licence']}. [Wikimedia Commons]({pics[q]['link'].replace('(', '%28').replace(')', '%29')})" for q in used)
    text = re.sub(r"## The (?:two )?large portraits in Same Sky.*?(?=## Portraits \()", lambda _: f"## The large portraits in Same Sky ({len(lines)})\n\nEach one links to its page, with the maker and the licence. Cut to fit a frame, otherwise unchanged.\n\n" + "\n".join(lines) + "\n\n", text, flags=re.S)
    page.write_text(text)
    print(len(chosen["rounds"]), "rounds,", len(chosen["openers"]), "opening pairs,", len(used), "portraits,", sum(f.stat().st_size for f in meet.glob("*")) // 1_000_000, "MB")


if __name__ == "__main__":
    rounds() if sys.argv[1:] == ["rounds"] else pool()
