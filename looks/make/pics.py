"""Crops and sizes the pictures for the trial looks. Faces and paintings are only cropped, never altered.
    python looks/make/pics.py <pictures dir> looks/pics"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter
Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1:3]
def load(n): return Image.open(f"{src}/{n}.jpg").convert("RGB")
def save(im, n, w=None, q=84):
    if w and im.width > w: im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.save(f"{out}/{n}.jpg", quality=q, optimize=True, progressive=True); print(n, im.size, os.path.getsize(f"{out}/{n}.jpg") // 1024, "KB")

save(load("palos"), "palos")
c = load("columbus"); save(c, "columbus", 1100); save(c.crop((330, 0, 930, 600)), "columbus-face", 160)
a = load("as11-37-5528"); save(a.crop((60, 60, 1600, 1945)), "armstrong", 1100); save(a.crop((500, 470, 1280, 1250)), "armstrong-face", 160)
save(load("as11-40-5903").crop((40, 0, 1880, 1874)), "moonwalk", 1800, 80)
s = load("stars").rotate(-24, Image.BICUBIC, expand=False).crop((900, 420, 3100, 1580)); save(s, "stars", 2200, 80)
if os.path.exists(f"{src}/ceiling.jpg"): save(load("ceiling"), "ceiling", 2600, 80)

# the Moon's surface, cut along its own horizon, to stand in front of the globe
m = load("KSC-as11-44-6549").crop((40, 0, 1900, 1480)); g = np.asarray(m.convert("L").filter(ImageFilter.GaussianBlur(4))).astype(float)
h, w = g.shape; xs, ys = [], []
for x in range(10, w - 10, 6):
    if 700 < x < 1090: continue            # Earth sits on the horizon here
    r = np.argmax(g[450:, x] > 45) + 450
    if r < 900: xs.append(x); ys.append(r)
p = np.poly1d(np.polyfit(xs, ys, 3)); line = p(np.arange(w)) + 4
print("horizon", round(line.min()), round(line.max()))
near = np.interp(np.arange(w), xs, ys)
line = np.where((np.arange(w) > 690) & (np.arange(w) < 1100), np.maximum(line, near) + 6, near + 3)
al = np.clip((np.arange(h)[:, None] - line[None]) / 4, 0, 1) * 255
im = np.dstack([np.asarray(m), al.astype("uint8")]); top = int(line.min()) - 4
Image.fromarray(im[top:top + 620]).save(f"{out}/moon.webp", quality=84, alpha_quality=90); print("moon", w, os.path.getsize(f"{out}/moon.webp") // 1024, "KB")

# the red panel of look 3: real sea floor, printed in one colour
t = Image.open("looks/tiles/paint/2-1-1.jpg").convert("L").crop((250, 40, 1000, 1024)); v = np.asarray(t).astype(float)
v = v - np.asarray(t.filter(ImageFilter.GaussianBlur(40))).astype(float); k = np.clip(1 + v / 150, .8, 1.16)[..., None]
save(Image.fromarray(np.clip(np.array([255, 78, 56]) * k, 0, 255).astype("uint8")), "redsea", 750, 80)
