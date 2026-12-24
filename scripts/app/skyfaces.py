"""Where the face is in each large portrait of Same Sky, as parts of a hundred, so a crop keeps the eyes in view.

Writes "faces" in facts/same-sky-pictures.json. Faces set there by hand stay, and "instead" names a better
picture on Wikimedia Commons where the one on the record is a statue from behind, a coin or a crowd.

    skyfaces.py path/to/face_detection_yunet_2023mar.onnx [name of a sheet to look at, and who]
"""
import json, sys
from pathlib import Path
import cv2, numpy

ROOT = Path(__file__).resolve().parents[2]
FILE, DIR = ROOT / "facts/same-sky-pictures.json", ROOT / ".cache/sky/pics"


def face(path, find):
    img = cv2.imdecode(numpy.fromfile(str(path), dtype="uint8"), cv2.IMREAD_COLOR)
    if img is None: return None
    h, w = img.shape[:2]
    best = None
    for long_side in (320, 640):
        k = long_side / max(h, w)
        find.setInputSize((round(w * k), round(h * k)))
        _, found = find.detect(cv2.resize(img, (round(w * k), round(h * k))))
        for f in found if found is not None else []:
            rank = float(f[14]) * (f[2] * f[3]) ** .5 / k
            if best is None or rank > best[0]: best = (rank, (f[0] + f[2] / 2) / k / w, (f[1] + f[3] / 2) / k / h, f[3] / k / h)
    return best and [round(best[1] * 100), round(best[2] * 100), round(best[3] * 100)]


def closer(q, find):
    """A full-length painting shows the robe and not the king: cut the larger copy (Q123.big) down to head and shoulders."""
    big = cv2.imdecode(numpy.fromfile(str(DIR / f"{q}.big"), dtype="uint8"), cv2.IMREAD_COLOR)
    f = face(DIR / f"{q}.big", find)
    if big is None or not f: return
    h, w = big.shape[:2]
    high = min(h, f[2] / 100 * h / .2)
    wide = min(w, high * .84)
    x, y = min(max(f[0] / 100 * w - wide / 2, 0), w - wide), min(max(f[1] / 100 * h - high * .3, 0), h - high)
    cv2.imencode(".png", big[round(y):round(y + high), round(x):round(x + wide)])[1].tofile(str(DIR / q))


def main():
    kept = json.loads(FILE.read_text()) if FILE.exists() else {"instead": {}, "by_hand": {}}
    find = cv2.FaceDetectorYN.create(sys.argv[1], "", (320, 320), .6, .3, 50)
    who = [p for p in sorted(DIR.glob("Q*"))]
    who = [p for p in who if "." not in p.name]
    for p in who:
        if (DIR / f"{p.name}.big").exists(): closer(p.name, find)
    got = {p.name: face(p, find) for p in who}
    kept["faces"] = dict(sorted({**{q: f[:2] for q, f in got.items() if f}, **kept["by_hand"]}.items()))
    FILE.write_text("{\n" + ",\n".join(f'"{k}": {json.dumps(v, ensure_ascii=False)}' for k, v in kept.items()) + "\n}\n")
    print(len(who), "pictures;", len(kept["faces"]), "with a face; none in:", *[q for q, f in got.items() if not f and q not in kept["by_hand"]])
    print("small face:", *[f"{q}:{f[2]}" for q, f in got.items() if f and f[2] < 14])


main()
