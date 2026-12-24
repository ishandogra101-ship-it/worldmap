/**
 * The colours of states and peoples.
 *
 * scripts/app/colours.py gives every state one of ten colours for good, and no
 * two states that ever stood side by side in the same year have the same one.
 * This file only says what the ten are. On the map they are a light tint over
 * the land, so each is also given here already mixed with it.
 */
import { getJson, keep } from "../data/fetch";
import type { PolityTier } from "../types";

export interface BorderProps {
  NAME?: string | null;
  SUBJECTO?: string | null;
  PARTOF?: string | null;
  [k: string]: unknown;
}

/** Low, dry land. The hills and the high ground are drawn over it. */
export const LAND = "#35352a";

const STATES = ["#b0543f", "#b8923f", "#4f8a68", "#8a70b2", "#5aa29b", "#b05a80", "#c8ad8c", "#8b974c", "#6480b8", "#a87c96"];
/** Peoples outside any state share one earth colour, in close shades: hundreds of homelands stand side by side in 1492. */
const PEOPLES = ["#a88b62", "#9c7f58", "#b1956c", "#94774f", "#a68e6a", "#a07c5c", "#98855f"];

const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
/** b laid over a, this much of it. */
export const mix = (a: string, b: string, much: number) => `#${[0, 1, 2].map((i) => Math.round(part(a, i) * (1 - much) + part(b, i) * much).toString(16).padStart(2, "0")).join("")}`;

/** How much of a state's colour is in the land it holds. */
const TINT = 0.37;
export const tint = (color: string) => (color.startsWith("#") ? mix(LAND, color, TINT) : LAND);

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
