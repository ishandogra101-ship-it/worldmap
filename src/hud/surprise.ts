import { select, setYear, store, say } from "../app/store";
import { lead, mayPicture } from "../data/picture";
import { mapController } from "../map/HistoricalMap";
import { midYear } from "../util";
import type { Entity } from "../types";

const seen: string[] = [];
/** Enough words to be a story, and a picture to go with it. */
const LEAST_WORDS = 45;

async function good(e: Entity): Promise<boolean> {
  try {
    const l = await lead(e.wp!);
    return !!l.pic && (l.text ?? "").split(" ").length >= LEAST_WORDS;
  } catch { return false; }
}

/** Take me somewhere interesting: famous, with a picture and something to read, and a different age each time. */
export async function somewhere(): Promise<void> {
  const now = store.get().year;
  const pool = store.get().entities.filter((e) => e.prominence >= 72 && e.wp && !e.wide && (e.portrait || (e.kind === "event" && e.endYear - e.startYear < 60)) && e.kind !== "city" && mayPicture(e) && !seen.includes(e.id));
  // the years are as crowded as the records are; pick the time first, so that the modern age does not win every draw
  const cuts = [-3000, -500, 300, 900, 1300, 1500, 1700, 1800, 1900, 2025];
  const parts = cuts.slice(1).map((to, i) => pool.filter((e) => { const y = midYear(e); return y >= cuts[i] && y < to && !(now >= cuts[i] && now < to); })).filter((l) => l.length > 2);
  let pick: Entity | undefined;
  const tried = Array.from({ length: 5 }, () => { const l = parts[Math.floor(Math.random() * parts.length)] ?? pool; return l[Math.floor(Math.random() * l.length)]; }).filter(Boolean);
  // ask about all of them at once, and take the first that is good enough
  pick = await Promise.any(tried.map(async (e) => { if (await good(e)) return e; throw 0; })).catch(() => tried.find((e) => e.portrait));
  if (!pick) { say("Nothing came up. Try again."); return; }
  seen.push(pick.id);
  store.set({ playing: false, story: null, followed: null, compareYear: null, here: null, opening: false });
  setYear(pick.kind === "event" ? pick.startYear : midYear(pick));
  select({ kind: "entity", entity: pick });
  mapController.frameEntity(pick);
}
