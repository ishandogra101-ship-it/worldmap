"""Download every source for the borders. Nothing already on disk is fetched twice."""
import json, lzma, subprocess, sys, time, urllib.parse, urllib.request, zipfile
from common import BASEMAP_YEARS, SRC, UA, WORK, iso

CLIO = "04b4e06bb4cce4f4834a057efbd23d4453619256"
RAW = "https://raw.githubusercontent.com/"
FILES = {
    "clio/c.zip": f"{RAW}Seshat-Global-History-Databank/cliopatria/{CLIO}/cliopatria.geojson.zip",
    "cshapes/gw.topojson.xz": f"{RAW}cran/cshapes/master/inst/extdata/cshapes_2_gw.topojson.xz",
    "ne/land.geojson": f"{RAW}nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_land.geojson",
    "ne/minor_islands.geojson": f"{RAW}nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_minor_islands.geojson",
}
BASEMAPS = "2bc211ee968eef5706857a171e68c199ae47c80f"
P3K = "f61462b20959e33b13e181c48d4ae86601ff7ce1"
FILES |= {f"peoples/{n}.geojson": f"{RAW}aourednik/historical-basemaps/{BASEMAPS}/geojson/world_{n}.geojson" for n in BASEMAP_YEARS}
FILES |= {
    "sites/p3k14c.csv": f"{RAW}people3k/p3k14c/{P3K}/inst/p3k14c_scrubbed_fuzzed.csv",
    "sites/intcal20.14c": "https://intcal.org/curves/intcal20.14c",
    "sites/shcal20.14c": "https://intcal.org/curves/shcal20.14c",
    # the authors' own open copies, CC BY 4.0
    "cities/chandler.csv": "https://ndownloader.figshare.com/files/5407640",
    "cities/ancient.csv": "https://ndownloader.figshare.com/files/5356132",
    "cities/modern.csv": "https://ndownloader.figshare.com/files/5407637",
}
OHM = "https://overpass-api.openhistoricalmap.org/api/interpreter"
OHM_UNTIL = 1914   # later shapes are not needed: CShapes covers the years after 1886
BATCH = 250


def fetch(url, data=None, timeout=330):
    for i in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, data, {"User-Agent": UA}), timeout=timeout).read()
        except Exception as e:
            if i == 5:
                raise
            print("  retry:", str(e)[:100], flush=True)
            time.sleep(20 * (i + 1))


def overpass(q):
    j = json.loads(fetch(OHM, urllib.parse.urlencode({"data": q}).encode()))
    if "remark" in j:
        raise SystemExit("OpenHistoricalMap stopped early: " + j["remark"])
    return j


def main():
    only = sys.argv[1:]          # "peoples" fetches just that folder
    for name, url in FILES.items():
        if only and name.split("/")[0] not in only:
            continue
        p = SRC / name
        if not p.exists():
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(fetch(url))
            print("fetched", name, flush=True)
    if only:
        return
    if not (SRC / "clio/cliopatria.geojson").exists():
        zipfile.ZipFile(SRC / "clio/c.zip").extract("cliopatria.geojson", SRC / "clio")
    if not (SRC / "cshapes/gw.topojson").exists():
        (SRC / "cshapes/gw.topojson").write_bytes(lzma.decompress((SRC / "cshapes/gw.topojson.xz").read_bytes()))

    (SRC / "ohm").mkdir(exist_ok=True)
    WORK.mkdir(exist_ok=True)
    tags = SRC / "ohm/admin2_tags.json"
    if not tags.exists():
        tags.write_text(json.dumps(overpass('[out:json][timeout:160];relation["boundary"="administrative"]["admin_level"="2"];out tags bb;')))
    ids = [e["id"] for e in json.loads(tags.read_text())["elements"] if (d := iso(e["tags"].get("start_date"))) and d[0] <= OHM_UNTIL]
    for i in range(0, len(ids), BATCH):
        p = SRC / f"ohm/geom_{i // BATCH:02d}.json"
        if not p.exists():
            p.write_text(json.dumps(overpass(f"[out:json][timeout:300];relation(id:{','.join(map(str, ids[i:i + BATCH]))})->.r;.r out body;way(r.r);out geom;")))
            time.sleep(2)
    print("sources ready:", len(ids), "OpenHistoricalMap shapes")


if __name__ == "__main__":
    main()
