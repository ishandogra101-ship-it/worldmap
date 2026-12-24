import first from "./first.json";

/** The one-round version that is handed out to be tried: the game, and nothing else. */
export const TRY = import.meta.env.VITE_TRY === "sky";
/** the only year it carries a map for */
export const TRY_YEAR = first.year;
