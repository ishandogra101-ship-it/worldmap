"""Start and end dates for every state either border source draws, from Wikidata.

Asks for whole records by id, 50 at a time, and waits when told to. Resumable:
what has been fetched is kept, so a stopped run carries on where it left off.
"""
import json, os, sys, time, urllib.error, urllib.parse, urllib.request
from common import CACHE, UA, clio_leaves, ohm_tags

OUT = CACHE / "work" / "wikidata.json"
KEEP = ("P571", "P576", "P580", "P582", "P31", "P1365")


def get(ids):
    q = urllib.parse.urlencode(dict(action="wbgetentities", format="json", maxlag=5, ids="|".join(ids),
                                    props="claims|labels|sitelinks", languages="en|mul", sitefilter="enwiki"))
    began, i = time.time(), 0
    while time.time() - began < 3600:
        wait = min(2 ** i, 60)
        try:
            r = urllib.request.urlopen(urllib.request.Request("https://www.wikidata.org/w/api.php?" + q, headers={"User-Agent": UA}), timeout=60)
            j = json.loads(r.read())
            if "error" not in j:
                return j["entities"]
            if j["error"]["code"] != "maxlag":
                raise SystemExit(j["error"])
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            wait = max(wait, int(e.headers.get("retry-after") or 0))
        except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError):
            pass
        i += 1
        time.sleep(wait + 1)
    raise SystemExit("Wikidata stayed busy for half an hour; run this again later")


def zones():
    """Every occupation zone Wikidata knows (instances of Q2577883), so occupied land gets its own name."""
    q = urllib.parse.urlencode(dict(query="SELECT ?z WHERE { ?z wdt:P31 wd:Q2577883 }"))
    for i in range(8):
        try:
            r = urllib.request.urlopen(urllib.request.Request("https://query.wikidata.org/sparql?" + q, headers={"User-Agent": UA, "Accept": "text/csv"}), timeout=60)
            return [x.rsplit("/", 1)[1] for x in r.read().decode().split()[1:]]
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            time.sleep(max(2 ** i, int(getattr(e, "headers", None) and e.headers.get("retry-after") or 0)))
    raise SystemExit("the query service stayed busy; run this again later")


def main():
    have = json.loads(OUT.read_text()) if OUT.exists() else {}
    zone = set(zones())
    have = {q: w for q, w in have.items() if q not in zone or w.get("zone")}     # asked again, for the state each one replaced
    want = {f["properties"]["Wikidata"] for f in clio_leaves()} | {e["tags"].get("wikidata") for e in ohm_tags()} | zone
    todo = sorted(q for w in want if w for q in [w.split(";")[0].strip()] if q[:1] == "Q" and q[1:].isdigit() and q not in have)
    print(f"{len(have)} on file, {len(todo)} to fetch", flush=True)
    for i in range(0, len(todo), 50):
        for q, e in get(todo[i:i + 50]).items():
            c = e.get("claims", {})
            have[q] = dict(**({"zone": True} if q in zone else {}), id=e.get("id", q), label=(e.get("labels", {}).get("en") or e.get("labels", {}).get("mul") or {}).get("value"),
                           wp=e.get("sitelinks", {}).get("enwiki", {}).get("title"),
                           claims={p: [dict(rank=s["rank"], v=s["mainsnak"].get("datavalue", {}).get("value")) for s in c[p]] for p in KEEP if p in c})
        OUT.write_text(json.dumps(have))
        print(i, flush=True)
        time.sleep(1)
    print("done", len(have), flush=True)


if __name__ == "__main__":
    main()
