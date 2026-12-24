import { store, select, setYear, MAX_YEAR } from "../app/store";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { loadSnapshot } from "./borders";
import { mapController } from "./HistoricalMap";
import type { State, Town } from "../search/find";
import type { Polygon, MultiPolygon } from "geojson";

/** The middle of the largest piece of land in a shape. */
function middle(g: Polygon | MultiPolygon): { lng: number; lat: number } {
  let best = { size: -1, lng: 0, lat: 0 };
  for (const [ring] of g.type === "Polygon" ? [g.coordinates] : g.coordinates) {
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    const w = Math.min(...xs), e = Math.max(...xs), s = Math.min(...ys), n = Math.max(...ys);
    const size = (e - w) * (n - s) * Math.cos(((n + s) / 2) * (Math.PI / 180));
    if (size > best.size) best = { size, lng: (w + e) / 2, lat: (s + n) / 2 };
  }
  return best;
}

/** Open a state. The year only moves if the state is not on the map in the year shown. */
export async function goToState(s: State): Promise<void> {
  const now = store.get().year;
  const year = now >= s.from && now <= s.to ? now : s.to >= MAX_YEAR ? MAX_YEAR : s.peak;
  const show = async (y: number) => {
    const snap = nearestSnapshot(await loadManifest(), y);
    const { fc, byGroup } = await loadSnapshot(snap.file);
    const f = fc.features.find((x) => x.properties?.NAME === s.name);
    return f ? { f, snap, whole: byGroup.get(String(f.properties!.__group)) } : null;
  };
  // some states leave the map for a while and come back
  let at = year, got = await show(at);
  if (!got && at !== s.peak) { at = s.peak; got = await show(at); }
  if (!got?.whole) return;
  const { f, snap, whole } = got, here = middle(f.geometry as Polygon | MultiPolygon);
  const own = f.properties!.NAME === whole.name;
  const spot = own ? { lng: whole.lng, lat: whole.lat } : here;
  setYear(at);
  select({
    kind: "polity", name: String(f.properties!.__name ?? s.name), group: whole.group, color: whole.color, tier: whole.tier, area: whole.area, ...spot,
    subjectTo: f.properties!.SUBJECTO ? String(f.properties!.SUBJECTO) : undefined, snapshotYear: snap.year,
  });
  mapController.framePolity({ ...whole, ...spot, area: own ? whole.area : s.km2 / 12_000 });
}

/** Open a present-day town, in the year already on screen. */
export function goToTown(t: Town): void {
  select({ kind: "place", name: t.name, region: t.region, people: t.people, lng: t.lng, lat: t.lat });
  mapController.flyTo(t.lng, t.lat, 5.6);
}
