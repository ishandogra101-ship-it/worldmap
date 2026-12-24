"""What the "Same Sky" game needs, from the same Wikidata records as the map.

    samesky.py                     public/data/lives.json: everybody a player can name as a guess
    samesky.py Q83672 Q935 FILE    one round: the person shown, the stranger, the year on the map and the clues

A life here is always birth to death. A reign is never used.
"""
import json, math, re, sys
from collections import defaultdict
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
    return of[best[0][0]] if best else None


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
    for r, e, b, d, at, about in people():
        out.append((r["f"], [r["q"], e["name"], clean(e.get("description")), b, d, at[0], at[1], at[2], int(about), int("portrait" in e)]))
    out.sort(key=lambda x: (-x[0], x[1][0]))
    (DATA / "lives.json").write_text(json.dumps([x for _, x in out], ensure_ascii=False, separators=(",", ":")))
    print(len(out), "people to guess from,", (DATA / "lives.json").stat().st_size // 1024, "KB")


def far(a, b):
    p, q = (math.radians(a[1]), math.radians(b[1]))
    h = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def age(born, then):
    return then[0] - born[0] - (1 if born[0] < 0 < then[0] else 0) - (then[1:] < born[1:])


def one(shown, stranger, where):
    got = {}
    for r, e, b, d, at, about in people():
        if r["q"] in (shown, stranger):
            got[r["q"]] = dict(id=r["q"], name=e["name"], what=clean(e.get("description")), born=day(r["c"], "P569"), died=day(r["c"], "P570"), lng=at[0], lat=at[1], place=at[2],
                               wp=e.get("wp", e["name"]), seat=[e["lng"], e["lat"], e.get("place")] if e.get("kind") == "ruler" else None)
    a, b = got[shown], got[stranger]
    assert a["born"] and a["died"] and b["born"] and b["died"], "a full date is missing"
    lo, hi = max(a["born"][0], b["born"][0]), min(a["died"][0], b["died"][0])
    assert hi - lo >= 5, "fewer than five shared years"
    year = (lo + hi) // 2
    # something of one or two years that the stranger was old enough to notice: well known, and less so the further away
    ev = [e for f in [DATA / "events.json", *sorted((DATA / "time").glob("[0-9]*.json"))] for e in json.loads(f.read_text())
          if e.get("kind") == "event" and "lng" in e and e["endYear"] - e["startYear"] <= 1 and b["born"][0] + 6 <= e["startYear"] < b["died"][0]
          and not e.get("approx") and not e.get("vague") and far((e["lng"], e["lat"]), (b["lng"], b["lat"])) < 1000]
    ev = sorted({e["id"]: e for e in ev}.values(), key=lambda e: far((e["lng"], e["lat"]), (b["lng"], b["lat"])) / 20 - e["prominence"])[:6]
    print("events:", [(e["name"], e["startYear"], e["prominence"]) for e in ev])
    first, last = sorted((a, b), key=lambda p: p["died"])
    b["field"] = re.sub(r"^(?:[A-Z][\w-]+ )+(?=[a-z])", "", b["what"]).capitalize()      # without the nationality, which the light already gives
    line = [last["name"], age(last["born"], first["died"]), first["name"]]
    Path(where).write_text(json.dumps(dict(year=year, shown=a, stranger=b, event=[ev[0]["name"], ev[0]["startYear"], ev[0].get("wp", ev[0]["name"])], line=line), ensure_ascii=False, indent=1) + "\n")
    print(Path(where).read_text())


if __name__ == "__main__":
    one(*sys.argv[1:4]) if len(sys.argv) == 4 else pool()
