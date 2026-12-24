import type { Entity } from "../types";
import { wasIn } from "../util";
import { periods, type NameRow } from "./entities";
import { getJson } from "./fetch";

/**
 * Who was in power, with the state they ruled as the border files name it.
 *
 * A person's record says "Ancient Rome" and the map says "Roman Empire". When a
 * ruler is put on the map their capital is looked up in the borders of each year
 * of the reign, and whichever state is drawn there is kept (publish.py, on_map).
 * So no list of matching names is needed here, only an equal name.
 */
export type Reign = Pick<Entity, "id" | "kind" | "name" | "startYear" | "endYear" | "prominence" | "office" | "lng" | "lat" | "born" | "died" | "approx" | "vague" | "lifeApprox" | "lifeVague" | "sure"> & {
  /** the states on the map this reign was over */
  states: string[];
  /** where the whole record is */
  row: NameRow;
};
type Line = [...NameRow, string[], string, number, number, Partial<Entity>];

const files = new Map<number, Promise<Reign[]>>();
function file(n: number): Promise<Reign[]> {
  let p = files.get(n);
  if (!p) {
    p = getJson<Line[]>(`data/reigns/${n}.json`).then((l) => l.map((x): Reign => {
      const row = x.slice(0, 8) as unknown as NameRow, [states, office, lng, lat, more] = x.slice(8) as [string[], string, number, number, Partial<Entity>];
      return { id: row[5], kind: "ruler", name: row[0], startYear: row[2], endYear: row[3], prominence: row[4], office, lng, lat, ...more, states, row };
    }));
    p.catch(() => files.delete(n));
    files.set(n, p);
  }
  return p;
}

/** Everybody certainly in power in one year, best known first. */
export async function reignsIn(year: number): Promise<Reign[]> {
  const n = (await periods()).findIndex((p) => p.from <= year && year <= p.to);
  return n < 0 ? [] : (await file(n)).filter((r) => wasIn(r, year));
}
