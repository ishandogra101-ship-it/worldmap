import { select, setYear, store } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { midYear } from "../util";

/** Take me somewhere interesting: well-known enough to have a story, and different every time. */
export async function somewhere(): Promise<void> {
  const pool = store.get().entities.filter((e) => e.prominence >= 60 && e.wp && (e.portrait || e.kind === "event") && !e.wide);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  if (!pick) return;
  store.set({ playing: false, story: null });
  setYear(pick.kind === "event" ? pick.startYear : midYear(pick));
  select({ kind: "entity", entity: pick });
  mapController.frameEntity(pick);
}
