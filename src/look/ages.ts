import { MIN_YEAR } from "../util";

/** The six ages the recorded sounds are chosen by. A help for finding a sound, not a claim that history divides cleanly. */
export interface Age { id: string; start: number }

export const AGES: Age[] = [
  { id: "ancient", start: MIN_YEAR }, { id: "classical", start: -800 }, { id: "medieval", start: 500 },
  { id: "sail", start: 1400 }, { id: "steam", start: 1780 }, { id: "modern", start: 1914 },
];

export const ageOf = (year: number): Age => AGES.reduce((a, b) => (year >= b.start ? b : a));
