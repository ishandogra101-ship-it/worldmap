/**
 * The colours of states and peoples.
 *
 * scripts/app/colours.py gives every state one of ten colours for good, and no
 * two states that ever stood side by side in the same year have the same one.
 * This file only says what the ten are. They were picked to stay apart from
 * each other, from the sea and from bare land.
 */
import { getJson, keep } from "../data/fetch";
import type { PolityTier } from "../types";

export interface BorderProps {
  NAME?: string | null;
  SUBJECTO?: string | null;
  PARTOF?: string | null;
  [k: string]: unknown;
}

const STATES = ["#e0321c", "#f7b71d", "#12804f", "#7a3fae", "#5fd0c4", "#d8286f", "#f8cdb2", "#a3a81f", "#74131f", "#e58ad0"];
/** Close shades of one earth colour: hundreds of homelands stand side by side in 1492. */
const PEOPLES = ["#dc9a56", "#c77a3a", "#ecb676", "#b96a34", "#d8a766", "#e08f5e", "#cf8a3f"];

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

export const colorForGroup = (key: string) => (key ? STATES[table.states[key] ?? hash(key) % STATES.length] : "transparent");
export const colorForPeople = (name: string) => PEOPLES[table.peoples[name] ?? hash(name) % PEOPLES.length];

/**
 * How big a state is, from the land it holds on the map in square degrees at
 * the equator. Fixed bands, so a state of one size reads the same in every
 * year. In 1700 the top band holds the six or seven world powers, and the
 * middle one thirty or so states such as France.
 */
export function tierForArea(area: number): PolityTier {
  return area >= 240 ? 0 : area >= 40 ? 1 : 2;
}
