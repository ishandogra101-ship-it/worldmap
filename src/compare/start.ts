import { comparePair, PAIRS, store } from "../app/store";
import { mapController } from "../map/HistoricalMap";

/** Splits the map between two years, or joins it again. */
export function startCompare(): void {
  if (store.get().compareYear !== null) { store.set({ compareYear: null }); return; }
  comparePair(PAIRS[0]);
  mapController.flyTo(PAIRS[0].lng, PAIRS[0].lat, PAIRS[0].zoom);
}
