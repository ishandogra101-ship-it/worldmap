"""Where things are, and the few conversions every step shares."""
import json, re
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache"
SRC = CACHE / "src"
WORK = CACHE / "work"
UA = "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)"
R = 6371.0088
LAST = 2024


def km2(g):
    """Area on the sphere, by the cylindrical projection that keeps area exact."""
    import shapely
    return shapely.area(shapely.transform(g, lambda c: np.c_[np.radians(c[:, 0]) * R, np.sin(np.radians(c[:, 1])) * R]))


def clio_leaves():
    fs = json.loads((SRC / "clio" / "cliopatria.geojson").read_text())["features"]
    return [f for f in fs if f["properties"]["Type"] == "POLITY" and not f["properties"]["Name"].startswith("(")]


def ohm_tags():
    return json.loads((SRC / "ohm" / "admin2_tags.json").read_text())["elements"]


# Years are counted the astronomer's way inside the pipeline (1 BCE is 0), so
# that spans add up across the change of era. They are written out as 1 BCE = -1.
def show(y):
    return y if y > 0 else y - 1


def from_hist(y):
    return y if y >= 0 else y + 1


def iso(s):
    """'1492', '1492-10', '-0043-03-15' -> (year, month, day), missing parts None."""
    m = re.match(r"^(-?\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?$", (s or "").strip())
    return (int(m[1]), m[2] and int(m[2]), m[3] and int(m[3])) if m else None
