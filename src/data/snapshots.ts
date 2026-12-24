import type { BorderManifestEntry } from "../types";
import { getJson, keep } from "./fetch";

export const loadManifest = keep(async () =>
  (await getJson<BorderManifestEntry[]>("data/borders/manifest.json")).sort((a, b) => a.year - b.year));

// Rows are the years in which the map changes. The source dates every shape, so
// between two rows nothing changes and the row before is the map for this year.
export function nearestSnapshot(
  manifest: BorderManifestEntry[],
  year: number,
): BorderManifestEntry {
  let chosen = manifest[0];
  for (const entry of manifest) {
    if (entry.year <= year) chosen = entry;
    else break;
  }
  return chosen;
}
