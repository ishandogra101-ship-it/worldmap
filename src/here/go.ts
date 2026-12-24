import { still } from "../util";
import { setYear, store, say } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { holdersOf, nearestTown } from "./spot";

export function openHere(): void {
  store.set({ page: "here", here: null, selection: null, story: null, compareYear: null, playing: false, followed: null, commandOpen: false, opening: false });
}

let asked = 0;
/** Shows everyone who held one spot, and starts to play them. */
export async function goHere(lng: number, lat: number, name?: string, run = true): Promise<void> {
  const mine = ++asked;
  const at = { lng, lat, name: name ?? "This spot", holders: null, at: 0, running: false };
  store.set({ page: "here", here: at, selection: null, story: null, compareYear: null, playing: false, followed: null, commandOpen: false, opening: false });
  mapController.flyTo(lng, lat, Math.max(mapController.map?.getZoom() ?? 0, 3.6));
  try {
    const [holders, town] = await Promise.all([holdersOf(lng, lat), name ? null : nearestTown(lng, lat).catch(() => null)]);
    if (mine !== asked || store.get().here === null) return;
    const first = Math.max(0, holders.findIndex((h) => h.what !== "blank"));
    store.set({ here: { ...at, name: town ? (town.km < 25 ? town.name : `Near ${town.name}`) : at.name, holders, at: run && !still() ? first : Math.max(0, holders.findIndex((h) => h.to >= store.get().year)), running: run && !still() && holders.some((h) => h.what !== "blank") } });
  } catch {
    if (mine === asked) store.set({ fault: "borders", here: null });
  }
}

export function showHolder(i: number, running = false): void {
  const h = store.get().here;
  if (!h?.holders?.[i]) return;
  store.set({ here: { ...h, at: i, running } });
  setYear(h.holders[i].from);
}

export function useMyPlace(): void {
  if (!navigator.geolocation) { say("Your browser cannot tell us where you are"); return; }
  say("Looking for you");
  navigator.geolocation.getCurrentPosition(
    (p) => void goHere(p.coords.longitude, p.coords.latitude),
    () => say("We could not find you. Type your town instead."),
    { timeout: 12_000, maximumAge: 600_000 },
  );
}
