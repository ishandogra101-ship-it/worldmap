import type { Map as GLMap, MapMouseEvent } from "maplibre-gl";
import { select, store } from "../app/store";
import { peoplesUnder, siteUnder, whyBlank } from "./ground";
import { stateUnder } from "./mapStyle";
import { polityAt } from "./pointLookup";
import { loadSnapshot } from "./borders";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import type { PolitySelection, Selection } from "../types";

/** The state that holds a spot in a year, read from the border file itself. */
export async function stateHolding(lng: number, lat: number, year: number): Promise<PolitySelection | null> {
  const snap = nearestSnapshot(await loadManifest(), year);
  const { fc, byGroup } = await loadSnapshot(snap.file);
  const held = polityAt(fc, lng, lat), s = held && byGroup.get(held.group);
  return held && s ? { kind: "polity", name: held.name, group: s.group, color: s.color, tier: s.tier, area: s.area, lng, lat, snapshotYear: snap.year, subjectTo: s.group !== held.name ? s.group : undefined } : null;
}

/** Opens whatever was pressed on a map of the given year. Both halves of Compare use it. */
export function pickAt(map: GLMap, ev: MapMouseEvent, year: number, snapshotYear: number, current: () => boolean): void {
  const site = siteUnder(map, ev.point);
  if (site) { select({ kind: "site", site }); return; }
  const f = stateUnder(map, ev.point);
  if (!f) {
    const [first, ...others] = peoplesUnder(map, ev.point);
    if (first) { select({ kind: "people", people: first, others }); return; }
    const { layers } = store.get();
    select(null);
    // the sea clears the selection; blank land says why it is blank
    const sea = map.queryRenderedFeatures(ev.point, { layers: ["sea"] }).length > 0;
    if (sea || !layers.political || !layers.peoples) return;
    // the borders may not be drawn yet, so the file has the last word on whether the land is blank
    const { lng, lat } = ev.lngLat;
    void stateHolding(lng, lat, year).then<Selection>((held) => held ?? whyBlank(lng, lat, year)).then((why) => {
      const s = store.get();
      if (current() && s.selection === null && (s.year === year || s.compareYear === year)) select(why);
    });
    return;
  }
  const p = f.properties as Record<string, string | number>;
  const group = String(p.__group || "");
  if (!group) return;
  select({
    kind: "polity",
    name: String(p.__name || p.NAME || group),
    group,
    subjectTo: p.SUBJECTO ? String(p.SUBJECTO) : undefined,
    partOf: p.PARTOF ? String(p.PARTOF) : undefined,
    color: String(p.__color || "#888"),
    // tier 0 is the largest band, so `||` would read it as missing and
    // relabel every major realm as a small one
    tier: (p.__tier === undefined ? 2 : Number(p.__tier)) as 0 | 1 | 2,
    area: 0,
    lng: ev.lngLat.lng,
    lat: ev.lngLat.lat,
    snapshotYear,
  });
}
