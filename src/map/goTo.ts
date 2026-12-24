import { store, select, setYear, MAX_YEAR } from "../app/store";
import { landsOf } from "../data/elsewhere";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { loadSnapshot, namesOf } from "./borders";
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

/** Opens a state that is on the map in this year, and turns the globe to it. False when it is not there. */
export async function showState(name: string, year: number): Promise<boolean> {
  const snap = nearestSnapshot(await loadManifest(), year);
  const { fc, byGroup } = await loadSnapshot(snap.file);
  const names = namesOf(fc, name), f = fc.features.find((x) => names.has(x.properties?.NAME)), whole = f && byGroup.get(String(f.properties!.__group));
  if (!f || !whole) return false;
  const p = f.properties!, own = name === whole.name;
  const spot = own ? { lng: whole.lng, lat: whole.lat } : middle(f.geometry as Polygon | MultiPolygon);
  if (year !== store.get().compareYear) setYear(year);
  select({
    kind: "polity", name, group: whole.group, color: whole.color, tier: whole.tier, area: whole.area, ...spot,
    subjectTo: p.SUBJECTO ? String(p.SUBJECTO) : undefined, partOf: p.PARTOF ? String(p.PARTOF) : undefined, snapshotYear: snap.year,
  });
  mapController.framePolity(own ? whole : { ...spot, area: landsOf(fc).find((l) => l.name === name)?.size ?? 40 });
  return true;
}

/** Open a state. The year only moves if the state is not on the map in the year shown. */
export async function goToState(s: State): Promise<void> {
  const now = store.get().year;
  const year = now >= s.from && now <= s.to ? now : s.to >= MAX_YEAR ? MAX_YEAR : s.peak;
  // some states leave the map for a while and come back
  if (!(await showState(s.name, year)) && year !== s.peak) await showState(s.name, s.peak);
}

/** Open a present-day town, in the year already on screen. */
export function goToTown(t: Town): void {
  select({ kind: "place", name: t.name, region: t.region, people: t.people, lng: t.lng, lat: t.lat });
  mapController.flyTo(t.lng, t.lat, 5.6);
}
