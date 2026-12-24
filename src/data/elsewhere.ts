import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { outerRings, ringCentroid } from "../map/borders";
import { isCultureArea } from "../map/kinds";
import { regionOf, type Region } from "./regions";
import type { Reign } from "./reigns";

export interface Land { name: string; /** the power it answered to, if not to itself */ over?: string; color: string; region: Region; size: number }
const known = new WeakMap<FeatureCollection, Land[]>();

/** Every state of a year with the part of the world that most of its land is in, biggest first. */
export function landsOf(fc: FeatureCollection): Land[] {
  const had = known.get(fc);
  if (had) return had;
  const by = new Map<string, { over: string; color: string; in: Map<Region, number> }>();
  for (const f of fc.features) {
    const name = String(f.properties?.NAME ?? "");
    if (!name || !f.geometry) continue;
    const s = by.get(name) ?? by.set(name, { over: String(f.properties!.SUBJECTO ?? ""), color: String(f.properties!.__color ?? "#888"), in: new Map() }).get(name)!;
    for (const ring of outerRings(f.geometry as Polygon | MultiPolygon)) {
      const [x, y, a] = ringCentroid(ring), r = regionOf(x, y);
      s.in.set(r, (s.in.get(r) ?? 0) + a);
    }
  }
  const all = [...by].map(([name, s]): Land => {
    const [region] = [...s.in].sort((a, b) => b[1] - a[1])[0];
    return { name, over: s.over && s.over !== name ? s.over : undefined, color: s.color, region, size: [...s.in.values()].reduce((a, b) => a + b, 0) };
  }).sort((a, b) => b.size - a.size);
  known.set(fc, all);
  return all;
}

/** The best-known person in power over any of these. */
export const rulerOf = (reigns: Reign[], names: Set<string>) => reigns.find((r) => r.states.some((n) => names.has(n)));

export interface Row { region: Region; land?: Land; ruler?: Reign }

/**
 * The rest of the world in one year: for each part of it the biggest state, and
 * who ruled it if that is known. No state is listed twice. South Asia is always
 * there, even when no state is drawn in it.
 */
export function elsewhere(lands: Land[], reigns: Reign[], home: Region, not: string, covers: (name: string) => Set<string>): Row[] {
  // a colony without a ruler of its own was under whoever ruled the power that held it
  const ruler = (land: Land) => reigns.find((r) => r.states.includes(land.name)) ?? (land.over ? rulerOf(reigns, covers(land.over)) : undefined);
  const rows = new Map<Region, Row>();
  for (const land of lands) {
    if (land.region === home || land.region === "Elsewhere" || land.name === not) continue;
    const had = rows.get(land.region)?.land;
    // a state before a people, whatever their sizes
    if (!had || (isCultureArea(had.name) && !isCultureArea(land.name))) rows.set(land.region, { region: land.region, land, ruler: ruler(land) });
  }
  if (home !== "South Asia" && !rows.has("South Asia")) rows.set("South Asia", { region: "South Asia" });
  return [...rows.values()].sort((a, b) => (b.land?.size ?? 0) - (a.land?.size ?? 0));
}
