"""Where the face is in each portrait, so a small round picture shows a face and not a hat.

Writes public/portraits/faces.json: file name -> [left, top, side], as parts of
a thousand of the picture's width. That square is what the app shows. A picture with no face in it,
or a face so small that it would only be a smudge, is no portrait: it is left out, and publish.py
then gives that person none.

    python scripts/app/faces.py path/to/face_detection_yunet_2023mar.onnx

The face finder is YuNet, from github.com/opencv/opencv_zoo (MIT).
"""
import json
import sys
from pathlib import Path

import cv2

ROOT = Path(__file__).resolve().parents[2]
# Leonardo is drawn from the side, which the finder takes for a much larger face
BY_HAND = {"Q762.jpg": [0, 130, 640]}
SMUDGE, UNSURE = 27, 45  # pixels of the file: smaller than the first is no face to look at, and below the second it has to be a sure one
WIDE = 2.1  # the square is this many times as tall as the face


def crop(path, find):
    img = cv2.imread(str(path))
    if img is None:
        return None
    h, w = img.shape[:2]
    best = None
    # old paintings are often small or dark, so look at two sizes and keep the surest answer
    for long_side in (320, 640):
        k = long_side / max(h, w)
        small = cv2.resize(img, (max(1, round(w * k)), max(1, round(h * k))))
        find.setInputSize((small.shape[1], small.shape[0]))
        _, faces = find.detect(small)
        for f in faces if faces is not None else []:
            x, y, fw, fh, sure = f[0] / k, f[1] / k, f[2] / k, f[3] / k, float(f[14])
            rank = sure * (fw * fh) ** 0.5
            if fh > 0.06 * h and (best is None or rank > best[0]):
                best = (rank, x + fw / 2, y + fh / 2, max(fw, fh), sure)
    if not best:
        return None
    _, cx, cy, size, sure = best
    side = min(size * WIDE, w, h)
    if side < SMUDGE or side < UNSURE and sure < 0.7:
        return None
    left = min(max(cx - side / 2, 0), w - side)
    top = min(max(cy - side / 2, 0), h - side)
    return [round(v / w * 1000) for v in (left, top, side)]


def main():
    find = cv2.FaceDetectorYN.create(sys.argv[1], "", (320, 320), 0.6, 0.3, 50)
    files = sorted((ROOT / "public/portraits").glob("Q*"))
    out = {p.name: c for p in files if (c := crop(p, find))}
    out.update(BY_HAND)
    (ROOT / "public/portraits/faces.json").write_text(json.dumps(out, separators=(",", ":")))
    print(f"{len(out)} of {len(files)} portraits have a face")


main()
