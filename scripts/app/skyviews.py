"""How often each possible person was read about on English Wikipedia in the last 60 days, and the first lines of the article,
which give birth and death a second time. Writes .cache/sky/views.json. A stopped run goes on where it was."""
import json, sys, time, urllib.parse, urllib.request, urllib.error
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/app")); sys.path.insert(0, str(ROOT / "scripts/wikidata"))
import samesky as s  # noqa: E402
UA = {"User-Agent": "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)"}
FILE = ROOT / ".cache/sky/views.json"
got = json.loads(FILE.read_text()) if FILE.exists() else {}
facts = json.loads((ROOT / ".cache/sky/facts.json").read_text())


def get(url):
    for i in range(6):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(min(90, int(e.headers.get("retry-after") or 2 ** i)))
        except OSError:
            time.sleep(2 ** i)
    raise SystemExit("gave up: " + url)


def main():
    want, where, f = {}, {}, {}
    for r, e, b, d, at, about in s.people():
        c, q = r["c"], r["q"]
        south = 66 < at[0] < 98 and 5 < at[1] < 37
        if about or e.get("disputed") or d - b >= 100 or q not in facts["pic"] or not s.day(c, "P569") or not s.day(c, "P570") or r["f"] < (40 if south else 62):
            continue
        want[q], where[q], f[q] = e.get("wp", e["name"]), south, r["f"]
    todo = [q for q in want if q not in got]
    print(len(want), "people,", len(todo), "to ask", flush=True)
    for i in range(0, len(todo), 50):
        part, sums, more = todo[i:i + 50], {}, {}
        for _ in range(12):     # the answer may come in pieces
            j = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(dict(action="query", format="json", formatversion=2, prop="pageviews", pvipdays=60, redirects=1, titles="|".join(want[q] for q in part), **more)))
            to = {n["from"]: n["to"] for k in ("normalized", "redirects") for n in j["query"].get(k, [])}
            for p in j["query"]["pages"]:
                if "pageviews" in p:
                    sums[p["title"]] = sum(v or 0 for v in p["pageviews"].values())
            more = j.get("continue")
            time.sleep(1)
            if not more:
                break
        for q in part:
            t = want[q]
            for _ in range(3):
                t = to.get(t, t)
            got[q] = dict(got.get(q, {}), views=sums.get(t, 0))
        FILE.write_text(json.dumps(got)); print(i, flush=True)
    died = {r[0]: r[4] for r in json.loads((ROOT / "public/data/lives.json").read_text())}
    south = {q for q in want if where[q]}
    need = [q for q in want if "intro" not in got[q] and (got[q]["views"] >= (16_000 if q in south else 85_000) or f[q] >= 125 and got[q]["views"] >= 30_000 or died.get(q, 2000) < 1850 and (got[q]["views"] >= 50_000 or f[q] >= 80 and got[q]["views"] >= 15_000))]
    print(len(need), "articles to open", flush=True)
    for i in range(0, len(need), 20):
        part = need[i:i + 20]
        j = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(dict(action="query", format="json", formatversion=2, prop="extracts", exintro=1, explaintext=1, exlimit=20, exchars=700, redirects=1, titles="|".join(want[q] for q in part))))
        to = {n["from"]: n["to"] for k in ("normalized", "redirects") for n in j["query"].get(k, [])}
        text = {p["title"]: p.get("extract", "") for p in j["query"]["pages"]}
        for q in part:
            t = want[q]
            for _ in range(3):
                t = to.get(t, t)
            got[q]["intro"] = text.get(t, "")
        FILE.write_text(json.dumps(got)); print("opened", i + len(part), flush=True); time.sleep(1)
    print("done", len(got), flush=True)


main()
