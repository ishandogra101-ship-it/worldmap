"""The people on the map, for the trial looks.
    python looks/make/extras.py <dump dir> looks/data looks/pics"""
import json, os, shutil, sys
dump, out, pics = sys.argv[1:4]
crop = json.load(open("public/portraits/faces.json"))
os.makedirs(f"{pics}/faces", exist_ok=True)
def face(p):
    f = os.path.basename(p["portrait"]); shutil.copy(f"public/portraits/{f}", f"{pics}/faces/{f}")
    return f, [0, 30, 960] if f == "Q762.jpg" else crop.get(f, [0, 0, 1000])     # Leonardo in pale chalk needs his whole head
def far(a, b): return abs(a["lng"] - b["lng"]) > 9 or abs(a["lat"] - b["lat"]) > 7
res = {}
for y in (1492, 1969):
    ps, keep = json.load(open(f"{dump}/{y}-people.json")), []
    for p in sorted(ps, key=lambda p: -p["prominence"]):
        if p["startYear"] > y - 20: continue     # grown up by then
        if p["name"].startswith("Pope"): continue     # not pope yet
        if y == 1492 and p["name"] in ("Leonardo da Vinci", "Christopher Columbus"): continue     # pale chalk; and the story has its own Columbus
        if all(far(p, k) for k in keep) and len(keep) < 14: keep.append(p)
    res[y] = []
    for p in keep:
        f, c = face(p); res[y].append(dict(n=p["name"], d=p["description"], at=[p["lng"], p["lat"]], f=f, c=c))
res["credits"] = {os.path.basename(p["portrait"]): p.get("portraitCredit") for y in (1492, 1969) for p in json.load(open(f"{dump}/{y}-people.json"))}
# one well-known face for each stretch of the timeline
everyone = [p for p in json.load(open("public/data/people.json")) if p.get("portrait")]
spans = [(-2700, -1200), (-700, -450), (-450, -300), (-120, 40), (100, 400), (500, 720), (740, 960), (1000, 1180), (1180, 1300), (1300, 1420),
         (1440, 1510), (1540, 1610), (1610, 1690), (1700, 1770), (1770, 1820), (1820, 1870), (1870, 1910), (1910, 1945), (1950, 1985), (1985, 2015)]
res["line"] = []
for a, b in spans:
    mid = [p for p in everyone if p["name"] != "Leonardo da Vinci" and a <= (p["startYear"] + p["endYear"]) / 2 <= b]
    if not mid: continue
    p = max(mid, key=lambda p: p["prominence"]); f, c = face(p)
    res["line"].append(dict(n=p["name"], y=round((p["startYear"] + p["endYear"]) / 2), f=f, c=c)); res["credits"][f] = p.get("portraitCredit")
json.dump(res, open(f"{out}/faces.json", "w"), ensure_ascii=False, separators=(",", ":"))
for y in (1492, 1969): print(y, [p["n"] for p in res[y]])
print([(p["n"], p["y"]) for p in res["line"]])
