"""Portraits for Same Sky, 500 pixels wide, from the picture on each person's Wikidata record.

Only public domain, Creative Commons, and the open licences of the Indian and British governments. Saves the originals in .cache/sky/pics
and what is known about them in .cache/sky/pics.json. A stopped run goes on where it was.

    skypics.py Q935 Q83672 ...      or, with no names, everybody in facts/same-sky.json
"""
import hashlib, html, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
UA = {"User-Agent": "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)"}
DIR, FILE = ROOT / ".cache/sky/pics", ROOT / ".cache/sky/pics.json"
DIR.mkdir(parents=True, exist_ok=True)
known = json.loads(FILE.read_text()) if FILE.exists() else {}
facts = json.loads((ROOT / ".cache/sky/facts.json").read_text())
FREE = re.compile(r"public domain|^cc|creative commons|no restrictions|pd|^GODL|^OGL|^attribution$", re.I)


def get(url, tries=60):
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code in (404, 400):
                return None
            time.sleep(min(700, int(e.headers.get("retry-after") or 2 ** i)) + 2)
        except OSError:
            time.sleep(min(60, 2 ** i))
    raise SystemExit("gave up: " + url[:120])


def plain(t):
    t = html.unescape(re.sub(r"<style.*?</style>|<[^>]+>", " ", t or "", flags=re.S))
    return re.sub(r"\s+", " ", t).strip()


def main():
    by_hand = json.loads((ROOT / "facts/same-sky-pictures.json").read_text())["instead"] if (ROOT / "facts/same-sky-pictures.json").exists() else {}
    want = [q for q in ([q for q in sys.argv[1:] if q[0] == "Q"] or sorted({p[k] for p in json.loads((ROOT / "facts/same-sky.json").read_text())["rounds"] + json.loads((ROOT / "facts/same-sky.json").read_text())["openers"] for k in ("shown", "stranger")}))]
    name = {q: by_hand.get(q) or urllib.parse.unquote(facts["pic"][q][0].split("FilePath/")[1].rstrip(">")) for q in want}
    if "pictures" in sys.argv:      # the picture server on its own, while another run asks for licences
        for i, q in enumerate(q for q in want if not (DIR / q).exists()):
            f = name[q].replace(" ", "_"); f = f[0].upper() + f[1:]; h = hashlib.md5(f.encode()).hexdigest(); u = urllib.parse.quote(f)
            b = get(f"https://thumb.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{u}/500px-{u}")
            if b: (DIR / q).write_bytes(b)
            print(i, q, bool(b), flush=True); time.sleep(3)
        return
    if "closer" in sys.argv:        # skyfaces.py finds these too small in their frame; it cuts them from a larger copy
        for q in want:
            if known.get(q, {}).get("url") and not (DIR / f"{q}.big").exists():
                b = get(re.sub(r"/500px-", "/960px-", known[q]["url"].split("?")[0])) or get(known[q]["url"].split("?")[0])
                (DIR / f"{q}.big").write_bytes(b); print(q, len(b), flush=True); time.sleep(3)
        return
    ask = [q for q in want if known.get(q, {}).get("file") != name[q]]
    for i in range(0, len(ask), 40):
        part = ask[i:i + 40]
        j = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(dict(action="query", format="json", formatversion=2, prop="imageinfo", iiprop="url|extmetadata|size", iiurlwidth=500, iiextmetadatafilter="LicenseShortName|Artist|LicenseUrl", redirects=1, titles="|".join("File:" + name[q] for q in part)))))
        to = {n["from"]: n["to"] for k in ("normalized", "redirects") for n in j["query"].get(k, [])}
        page = {p["title"]: p for p in j["query"]["pages"]}
        for q in part:
            t = "File:" + name[q]
            for _ in range(3): t = to.get(t, t)
            ii = (page.get(t, {}).get("imageinfo") or [None])[0]
            if not ii: known[q] = dict(file=name[q], bad="not found"); continue
            m = {k: plain(v["value"]) for k, v in ii["extmetadata"].items()}
            ok = bool(FREE.search(m.get("LicenseShortName", "")))
            by = re.sub(r"\s*\(?(talk|contribs|Life time:|Details).*$", "", m.get("Artist", "")).strip()
            by = re.sub(r"^(Unknown (artist|author|photographer)|Unidentified \w+)\b.*$", r"Unknown \2", by).replace("Unknown None", "Unknown artist")[:70] or "Unknown artist"
            known[q] = dict(file=name[q], url=ii.get("thumburl") or ii["url"], link=ii["descriptionurl"], by=by, licence=m.get("LicenseShortName", ""), **({} if ok else {"bad": "licence"}))
        FILE.write_text(json.dumps(known, ensure_ascii=False)); print("asked", i + len(part), flush=True); time.sleep(2)
    todo = [q for q in want if "bad" not in known[q] and not ((DIR / q).exists() and known[q].get("got", known[q]["file"]) == known[q]["file"])]
    print(len(want), "wanted;", len(todo), "to fetch; no good:", [(q, known[q]["bad"], known[q].get("licence")) for q in want if "bad" in known[q]], flush=True)
    for i, q in enumerate(todo):
        b = get(known[q]["url"].split("?")[0])
        if not b: known[q]["bad"] = "no file"; continue
        (DIR / q).write_bytes(b); known[q]["got"] = known[q]["file"]
        if i % 20 == 0: FILE.write_text(json.dumps(known, ensure_ascii=False)); print(i, flush=True)
        time.sleep(1.2)
    FILE.write_text(json.dumps(known, ensure_ascii=False)); print("done", flush=True)


main()
