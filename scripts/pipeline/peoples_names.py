"""Looks up every name on the peoples maps in Wikidata.

The maps give a name and an outline and nothing else. Wikidata says what the
name is (a people, a culture, a state, a modern organisation) and when it began.
Wikipedia resolves the names, spellings and redirects included, 50 at a time, and
gives the Wikidata id of each article. Waits when told to, and keeps what it has.
"""
import json, re, time, unicodedata, urllib.error, urllib.parse, urllib.request
from common import BASEMAP_YEARS, ROOT, SRC, UA
from wikidata import get

KEPT = ROOT / "facts/peoples"      # committed, so a rebuild does not have to ask again
FOUND = KEPT / "names.json"
ITEMS = KEPT / "items.json"
CLASSES = KEPT / "classes.json"
CATS = KEPT / "categories.json"
KEEP = ("P31", "P279", "P571", "P576", "P580", "P582", "P1249", "P2348", "P17", "P625")


# "Crow" is a bird on Wikipedia; "Crow people" is not
ENDINGS = (" people", "", " tribe", " culture")


def plain(s):
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
    return re.sub(r"[^\w]+", " ", s.casefold()).strip()


def variants(name):
    """'Chahta Yakni (Choctaw)' -> both names; 'Akawaio/Akawayo' -> both spellings."""
    outer = re.sub(r"[(\[].*?[)\]]|[\[(]", " ", name)
    inner = re.findall(r"[(\[](.*?)[)\]]", name)
    out = [name]
    for part in [*inner, outer]:
        out += re.split(r"\s*/\s*|\s+/\s+", part)
    seen, keep = set(), []
    for v in (re.sub(r"\s+", " ", x).strip(" -,;") for x in out):
        if len(v) > 1 and plain(v) and plain(v) not in seen:
            seen.add(plain(v))
            keep.append(v)
    return keep


def wiki(**params):
    """One question to Wikipedia, waiting for as long as it asks."""
    q = urllib.parse.urlencode(dict(action="query", format="json", formatversion=2, maxlag=5, **params))
    began, i = time.time(), 0
    while time.time() - began < 1800:
        wait = min(2 ** i, 60)
        try:
            j = json.loads(urllib.request.urlopen(urllib.request.Request("https://en.wikipedia.org/w/api.php?" + q, headers={"User-Agent": UA}), timeout=60).read())
            if "error" not in j:
                return j
            if j["error"]["code"] != "maxlag":
                raise SystemExit(j["error"])
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            wait = max(wait, int(e.headers.get("retry-after") or 0))
        except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError):
            pass
        i += 1
        print(f"  told to wait {wait + 1} s", flush=True)
        time.sleep(wait + 1)
    raise SystemExit("Wikipedia stayed busy; run this again later")


def ask(titles):
    """title -> Wikidata id of the article it leads to. Pages that only list meanings are left out."""
    r = wiki(redirects=1, prop="pageprops", ppprop="wikibase_item|disambiguation", titles="|".join(titles))["query"]
    step = {x["from"]: x["to"] for x in r.get("normalized", [])}
    hop = {x["from"]: x["to"] for x in r.get("redirects", [])}
    ids = {x["title"]: x.get("pageprops", {}) for x in r["pages"]}
    out = {}
    for t in titles:
        k = step.get(t, t)
        p = ids.get(hop.get(k, k), {})
        out[t] = None if "disambiguation" in p else p.get("wikibase_item")
    return out


def categories(titles):
    """article -> the categories Wikipedia's editors put it in"""
    have = json.loads(CATS.read_text()) if CATS.exists() else {}
    todo = sorted(set(titles) - set(have))
    for i in range(0, len(todo), 50):
        more, got = {}, {t: [] for t in todo[i:i + 50]}
        while more is not None:
            j = wiki(prop="categories", clshow="!hidden", cllimit="max", titles="|".join(got), **more)
            for p in j["query"]["pages"]:
                got.setdefault(p["title"], []).extend(c["title"][9:] for c in p.get("categories", []))
            more = j.get("continue")
            time.sleep(1)
        have |= got
        CATS.write_text(json.dumps(have, ensure_ascii=False, indent=0))
    print(len(have), "articles with categories", flush=True)



def slim(e):
    c = e.get("claims", {})
    lab = e.get("labels", {})
    return dict(label=(lab.get("en") or lab.get("mul") or {}).get("value"), wp=e.get("sitelinks", {}).get("enwiki", {}).get("title"),
                claims={p: [dict(rank=s["rank"], v=s["mainsnak"].get("datavalue", {}).get("value")) for s in c[p]] for p in KEEP if p in c})


def fetch(ids, path):
    have = json.loads(path.read_text()) if path.exists() else {}
    todo = sorted(set(ids) - set(have))
    for i in range(0, len(todo), 50):
        for q, e in get(todo[i:i + 50]).items():
            have[q] = slim(e)
        path.write_text(json.dumps(have, ensure_ascii=False, indent=0))
        time.sleep(1)
    return have


def ids_of(item, p):
    return [s["v"]["id"] for s in item.get("claims", {}).get(p, []) if s["rank"] != "deprecated" and isinstance(s["v"], dict) and "id" in s["v"]]


def main():
    names = set()
    for n in BASEMAP_YEARS:
        names |= {(f["properties"].get("NAME") or "").strip() for f in json.loads((SRC / f"peoples/{n}.geojson").read_text())["features"]}
    texts = sorted({v for n in names if n for v in variants(n)})
    KEPT.mkdir(parents=True, exist_ok=True)
    found = json.loads(FOUND.read_text()) if FOUND.exists() else {}
    tidy = lambda t: re.sub(r"\s+", " ", re.sub(r"[#<>\[\]{}|_]", " ", t)).strip()
    print(len(names), "names,", len(texts), "spellings", flush=True)
    for ends in (ENDINGS[:2], ENDINGS[2:]):          # the rarer endings only where the first two found nothing
        todo = sorted({tidy(t) + e for t in texts for e in ends if tidy(t) and not any(found.get(tidy(t) + x) for x in ENDINGS)} - set(found))
        print(len(todo), "titles to look up", flush=True)
        for i in range(0, len(todo), 50):
            found |= ask(todo[i:i + 50])
            if i % 500 == 0:
                FOUND.write_text(json.dumps(found, ensure_ascii=False, indent=0))
                print(i, flush=True)
            time.sleep(1)
        FOUND.write_text(json.dumps(found, ensure_ascii=False, indent=0))
    items = fetch({q for q in found.values() if q}, ITEMS)
    print(len(items), "records", flush=True)
    kinds = {k for it in items.values() for k in ids_of(it, "P31") + ids_of(it, "P279")}
    for _ in range(6):   # climb towards "ethnic group", "state", "organisation"
        classes = fetch(kinds, CLASSES)
        more = {k for q in kinds for k in ids_of(classes.get(q, {}), "P279")} - kinds
        print(len(kinds), "classes,", len(more), "above them", flush=True)
        if not more:
            break
        kinds |= more
    folk = {k for k in kinds if "Q41710" in ids_of(classes.get(k, {}), "P279")} | {"Q41710", "Q133311", "Q2472587", "Q103817"}
    categories({it["wp"] for it in items.values() if it.get("wp") and folk & set(ids_of(it, "P31"))})
    print("done")


if __name__ == "__main__":
    main()
