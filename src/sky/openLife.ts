import { person } from "../app/link";
import { select, setYear, store } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import type { Entity } from "../types";
import type { Known, Life } from "./lives";

/** The panel of somebody known here by id, once their record has come. */
export async function openLife(p: Life | Known, year?: number): Promise<void> {
  const born = typeof p.born === "number" ? p.born : p.born[0], died = typeof p.died === "number" ? p.died : p.died[0];
  setYear(year ?? (Math.round((born + died) / 2) || 1));
  store.set({ opening: false });
  mapController.flyTo(p.lng, p.lat, 4);
  const find = (): Entity | undefined => store.get().entities.filter((e) => e.id.split("#")[0] === p.id).sort((a, b) => a.startYear - b.startYear)[0];
  const e = find() ?? (await person(p.id, store.get().year, [p.lat, p.lng, 4]));
  if (e) select({ kind: "entity", entity: e });
}
