/**
 * The colours of states and peoples.
 *
 * scripts/app/colours.py gives every state one of ten colours for good, and no
 * two states that ever stood side by side in the same year have the same one.
 * This file only says what the ten are. globe/shaders.ts lays them over the Earth.
 */
import { getJson, keep } from "../data/fetch";
import type { PolityTier } from "../types";

export interface BorderProps {
  NAME?: string | null;
  SUBJECTO?: string | null;
  PARTOF?: string | null;
  [k: string]: unknown;
}

/** Ten colours tuned by eye to one lightness, once for each look: over the satellite picture, and over the pale atlas. */
export const DARK = ["#e59a83", "#e6c27a", "#8fcf9f", "#b9a6e6", "#7fd0cf", "#e394bb", "#dfc7a6", "#bfd07e", "#93b6ee", "#cfa7c9"];
export const LITE = ["#d98f7c", "#dcb765", "#8fbf97", "#ab9bd1", "#7fbcbb", "#d38fb0", "#cdb190", "#b3c06f", "#8fafd9", "#bd9bb8"];
/** Peoples outside any state share one earth colour. */
const EARTH = "#b99a6e";

let table: { states: Record<string, number>; peoples: Record<string, number> } = { states: {}, peoples: {} };
/** Without the table the colours still work, but two neighbours could look alike. */
export const loadColours = keep(async () => { table = await getJson<typeof table>("data/colours.json"); });

/** The state a shape answers to: an empire and what is under it share one colour. */
export function groupKey(props: BorderProps): string {
  return (props.SUBJECTO || props.NAME || "").toString().trim();
}

function hash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return Math.abs(h);
}

/** Which of the ten a state has. */
export const slotOf = (key: string) => table.states[key] ?? hash(key) % DARK.length;
export const colorForGroup = (key: string) => (key ? DARK[slotOf(key)] : "transparent");
export const colorForPeople = (_name: string) => EARTH;

/**
 * How big a state is, from the land it holds on the map in square degrees at
 * the equator. Fixed bands, so a state of one size reads the same in every
 * year. In 1700 the top band holds the six or seven world powers, and the
 * middle one thirty or so states such as France.
 */
export function tierForArea(area: number): PolityTier {
  return area >= 240 ? 0 : area >= 40 ? 1 : 2;
}
