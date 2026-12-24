"""Writes docs/report.md: how complete and how right the atlas is, in plain words.

Runs last, on the files a visitor gets. Every number is counted here, none is
typed in. The sample of 100 comes from scripts/wikidata/prove.mjs, and
facts/sample-read.json holds what was found when its odd ones were read.
"""
import collections, json, multiprocessing, os
import numpy as np
import shapely
from common import ROOT, WORK
from peoples_report import land_points, measure

DATA = ROOT / "public/data"
YEARS = [-y for y in range(3000, 0, -100)] + [1] + list(range(100, 2001, 100)) + [2024]
when = lambda y: f"{-y} BC" if y < 0 else str(y)


def load(p, other=None):
    p = ROOT / p
    return json.loads(p.read_text()) if p.exists() else other


def everybody():
    got = {}
    for f in (DATA / "time").glob("[0-9]*.json"):
        for e in json.loads(f.read_text()):
            got[e["id"]] = dict(e, wp=e.get("wp", e["name"]))     # publish.py leaves the title out when it is the name
    return got


def missing(all_):
    """Well-known names that are still not shown, and what the rules said about each."""
    must, why = load("facts/must-have.json"), load("facts/people-report.json")["wanted"]
    have = {e.get("wp") for e in all_.values()}
    now = load("facts/renamed.json", {})       # Wikipedia's title for it today
    out = []
    for t in must["people"] + must["events"]:
        if now.get(t, t) not in have:
            out.append((t, why.get(now.get(t, t), "not found under this title")))
    return len(must["people"]) + len(must["events"]), out


def main():
    land_points()
    with multiprocessing.get_context("fork").Pool(os.cpu_count()) as pool:
        rows = pool.map(measure, YEARS, chunksize=1)
    o = ["# How complete and how right is the atlas?", "", "Written by `scripts/pipeline/prove.py` after every run. The numbers are counted from the files the site loads.", "",
         "## Land covered, century by century", "",
         "Antarctica is left out. Each piece of land is counted once, in the first column that fits. A dated site counts for the land within 50 km.", "",
         "| Year | States | Named peoples | Broad labels | Dated sites only | Blank |", "|---|---|---|---|---|---|"]
    o += [f"| {when(y)} | " + " | ".join(f"{x:.0%}" for x in v) + " |" for y, v, _, _ in rows]
    o += ["", 'A broad label is a way of life or a large group, such as "Siberians". It is not a nation.']

    r = load("facts/people-report.json")
    pe = load(".cache/work/peoples_note.json", {})
    good = ("people", "culture", "land", "broad", "dated by OpenHistoricalMap")
    sites = load(".cache/work/sites.json", {}).get("why", {})
    b = load(".cache/work/decisions.json", {})
    ohm = len(b.get("refused", [])) + len(b.get("claim only, not shown", [])) + len(b.get("OpenHistoricalMap shapes that could not be used", []))
    o += ["", "## Found, shown and refused", "", "| | Found | Shown | Refused |", "|---|---|---|---|",
          f"| People and events | {r['found']:,} | {r['people_shown'] + r['events']:,} | {r['found'] - r['people_shown'] - r['events']:,} |",
          f"| Outlines of peoples | {sum(map(len, pe.values())):,} | {sum(len(pe.get(k, [])) for k in good):,} | {sum(len(v) for k, v in pe.items() if k not in good):,} |",
          f"| Radiocarbon samples | {sites.get('samples', 0):,} | {sites.get('used', 0):,} | {sites.get('samples', 0) - sites.get('used', 0):,} |",
          f"| Older outlines from OpenHistoricalMap | {r['ohm_shapes']:,} | {r['ohm_shapes'] - ohm:,} | {ohm:,} |", "",
          f"The {r['people_shown']:,} people shown include {r['ruler_people']:,} rulers, who have {r['rulers']:,} reigns between them. Of the {r['events']:,} events, {r['pinned']:,} are pinned to a place. The other {r['events'] - r['pinned']:,} spread over too large an area, or their source names only the country, so they are in the lists and in search only.", "",
          "Why people and events were refused. Someone with several offices can be counted more than once.", "", "| Reason | Times | Best known |", "|---|---|---|"]
    for k, n in r["refused"].items():
        o.append(f"| {k} | {n:,} | {', '.join(list(dict.fromkeys(x[0] for x in r['examples'].get(k, [])))[:5])} |")

    o += ["", "## Where two sources disagree", ""]
    d = [x for x in b.get("disagree", [])]
    o += [f"- State dates: Cliopatria and Wikidata are more than ten years apart {len(d):,} times. Cliopatria's year is kept, unless both other sources overrule it ({len(b.get('Cliopatria overruled on an end by the other two', []))} times).",
          f"- Outlines: Cliopatria and OpenHistoricalMap draw {len(b.get('outlines differ', [])):,} states differently. The finer one is used, trimmed to what Cliopatria says was held.",
          f"- Rulers: {r['clash_count']:,} reigns were refused because the border map gives the capital to another state that year. The best known:", "", "| Ruler | State in Wikidata | Capital | Year | State on the map |", "|---|---|---|---|---|"]
    seen = set()
    for _, n, s, c, y, h in r["clashes"]:
        if (n, s) not in seen and len(seen) < 30:
            seen.add((n, s))
            o.append(f"| {n} | {s} | {c} | {when(y)} | {h} |")

    if r.get("below"):
        o += ["", "Offices refused because the state's own record does not list them, or anything like them, as its head:", ""]
        o.append("; ".join(f"{office} in {state} ({n})" for office, state, n in r["below"][:25]) + ".")

    read = load("facts/sample-read.json", {"seed": None, "rows": {}})
    for title, file, what in (("A hundred picked at random", "facts/sample.json", "Any person or event"),
                              ("Fifty reigns and fifty events", "facts/sample-rulers.json", "Most of the first hundred are modern people, so this one is only reigns and events")):
        s = load(file)
        if not s:
            continue
        said = read["rows"] if read["seed"] == s["seed"] else {}
        verdicts = {x["id"]: said.get(x["id"], {}).get("verdict", x["verdict"]) for x in s["rows"]}
        c = collections.Counter(verdicts.values())
        sure = c["agrees"] + c["wrong"]
        o += ["", f"## {title}", "", f"{what}. {len(s['rows'])} records, picked by a random number and checked against the Wikipedia article: the years, and for an event the place.", "",
              f"- {c['agrees']} agree.", f"- {c['wrong']} {'differs, and is' if c['wrong'] == 1 else 'differ, and are'} counted as wrong.", f"- {c['cannot tell']} could not be checked. There is no English article, or it gives no clear date."]
        if c["to read"]:
            o.append(f"- {c['to read']} differ and have not been read yet.")
        if sure:
            o += ["", f"Of the {sure} that could be checked, {c['wrong'] / sure:.0%} are wrong.", ""]
        o += [f"- {'Wrong' if verdicts[x['id']] == 'wrong' else 'Not clear'}: {x['name']}. {said[x['id']]['note']}" for x in s["rows"] if x["id"] in said and verdicts[x["id"]] != "agrees"]
    o += ["", "Two cautions. A hundred is a small sample, so the true rate could be a few points higher or lower. And Wikidata takes many dates from Wikipedia, so the two are not fully separate: a mistake that both share would not show up here.",
          "Birthplaces and capitals are not part of this check."]

    n, gone = missing(everybody())
    o += ["", "## Well-known things still missing", "", f"{n - len(gone)} of the {n} names on the test list are shown. The list is only used to test. Nothing is added from it.", ""]
    o += ["| Missing | Why |", "|---|---|"] + [f"| {t} | {w} |" for t, w in gone] if gone else []
    kept = b.get("old correction still used, because no source settles it", [])
    if kept:
        by = collections.OrderedDict()
        for name, f, t, w, _ in kept:
            k = by.setdefault((name, w), [f, t])
            k[0], k[1] = min(k[0], f), max(k[1], t)
        o += ["", "## Old border corrections still in use", "", f"Rules that compare sources have replaced most of the old hand-made list. These {len(by)} remain, because no source we use settles them. Their shapes are Cliopatria's own.", "", "| Shown as | Years | Why |", "|---|---|---|"]
        fix = lambda y: when(y if y > 0 else y - 1)
        o += [f"| {name} | {fix(f)} to {fix(t)} | {w} |" for (name, w), (f, t) in by.items()]
    (ROOT / "docs/report.md").write_text("\n".join(o) + "\n")
    print("\n".join(o)[:6000])


if __name__ == "__main__":
    main()
