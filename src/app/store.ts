import { TRY, tryYear } from "../sky/try";
import type { Puzzle } from "../sky/lives";
import { useEffect, useReducer, useRef } from "react";
import type { Holder } from "../here/spot";
import type { Entity, LayerId, PolitySummary, Selection, HoverInfo } from "../types";

/** year: everything known for the year on screen; here: who held one spot; saved: what you kept and where you have been */
export type Page = "year" | "stories" | "here" | "saved" | "more" | "far";
export type Speed = "slow" | "normal" | "fast";
/** One spot through all of time. `at` is the holder on screen, and `running` steps through them. */
export interface Here { lng: number; lat: number; name: string; holders: Holder[] | null; at: number; running: boolean }
/** A line said while history plays. */
export interface Call { year: number; text: string; lng?: number; lat?: number }
/** Same Sky: one person shown, one to be named. */
export type Clue = "field" | "event" | "face" | "initials";
export interface SkyRound { no: number; /** null until it has come */ z: Puzzle | null; lost?: boolean; guesses: string[]; clues: Clue[]; /** over: the stranger is known, one way or the other */ over: boolean; won: boolean }
export interface Followed { label: string; from: number; to: number; who?: Entity }
/** What has gone wrong; hud/Trouble.tsx says it in words. */
export type Fault = "no-map" | "lost" | "crash" | "borders" | "people";

export interface AtlasState {
  /** the year the user has chosen */
  year: number;
  /** goes up each time something other than the clock asks for a year, even for the one it already is */
  asked: number;
  /** the year actually drawn (nearest mapped snapshot <= year) */
  snapshotYear: number | null;
  zoom: number;
  playing: boolean;
  selection: Selection | null;
  hover: HoverInfo | null;
  entities: Entity[];
  polities: PolitySummary[];
  layers: Record<LayerId, boolean>;
  commandOpen: boolean;
  aboutOpen: boolean;
  /** entity or polity the timeline is scoped to, if any */
  followed: Followed | null;
  speed: Speed;
  call: Call | null;
  here: Here | null;
  /** a round of Same Sky */
  sky: SkyRound | null;
  /** the globe turns by itself until anything is touched */
  opening: boolean;
  /** the pale look instead of the satellite one */
  atlas: boolean;
  /** how much of the first download has come, 0 to 1 */
  loaded: number;
  /** the games have slid out */
  games: boolean;
  /** rivers from OpenStreetMap are on the map, so it says so for a while */
  onLoan: boolean;
  /** a short word at the bottom of the screen, such as "Link copied" */
  said: string | null;
  /**
   * The second year, when the map is split. `year` remains the left-hand year,
   * so every other part of the app keeps working unchanged while compare is on.
   */
  compareYear: number | null;
  /** a guided path being walked, and where along it */
  story: { id: string; index: number } | null;
  booted: boolean;
  loadingMap: boolean;
  /** a page of our own, shown where a selection would be */
  page: Page | null;
  fault: Fault | null;
  /** goes up by one each time the reader asks to try again */
  attempt: number;
}

const initial: AtlasState = {
  year: 1581,
  asked: 0,
  snapshotYear: null,
  zoom: 2,
  playing: false,
  selection: null,
  hover: null,
  entities: [],
  polities: [],
  layers: { political: true, peoples: true, sites: true, rulers: true, figures: true, events: true, cities: true, labels: true },
  commandOpen: false,
  aboutOpen: false,
  followed: null,
  speed: "slow",
  call: null,
  here: null,
  sky: null,
  opening: false,
  atlas: (() => { try { return localStorage.getItem("atlas.look") === "atlas"; } catch { return false; } })(),
  loaded: 0,
  games: false,
  onLoan: false,
  said: null,
  compareYear: null,
  story: null,
  booted: false,
  loadingMap: true,
  page: null,
  fault: null,
  attempt: 0,
};

type Listener = () => void;

class AtlasStore {
  private state: AtlasState = initial;
  private listeners = new Set<Listener>();

  get(): AtlasState { return this.state; }

  set(patch: Partial<AtlasState> | ((s: AtlasState) => Partial<AtlasState>)): void {
    const next = typeof patch === "function" ? patch(this.state) : patch;
    let changed = false;
    for (const k of Object.keys(next) as (keyof AtlasState)[]) {
      if (!Object.is(this.state[k], next[k])) { changed = true; break; }
    }
    if (!changed) return;
    this.state = { ...this.state, ...next };
    this.listeners.forEach((l) => l());
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  }
}

export const store = new AtlasStore();

/**
 * Subscribe to a slice. Components only re-render when their own slice changes,
 * so dragging the timeline doesn't rebuild the tree — the map reads the store
 * imperatively instead.
 */
export function useAtlas<S>(
  select: (s: AtlasState) => S,
  isEqual: (a: S, b: S) => boolean = Object.is,
): S {
  const [, force] = useReducer((c: number) => c + 1, 0);
  const selectRef = useRef(select);
  selectRef.current = select;
  const valueRef = useRef<S>(select(store.get()));

  const current = select(store.get());
  if (!isEqual(valueRef.current, current)) valueRef.current = current;

  useEffect(() => {
    return store.subscribe(() => {
      const next = selectRef.current(store.get());
      if (!isEqual(valueRef.current, next)) {
        valueRef.current = next;
        force();
      }
    });
  }, [isEqual]);

  return valueRef.current;
}

// ---- actions ----

export const MIN_YEAR = -3000;
export const MAX_YEAR = 2024;

/** Goes to a year. The clock takes the globe there (timeline/clock.ts). */
export function setYear(year: number): void {
  if (TRY) year = tryYear(year);
  // There was no year 0: 1 BCE is followed by 1 CE.
  const clamped = Math.max(MIN_YEAR, Math.min(MAX_YEAR, Math.round(year))) || (store.get().year < 0 ? 1 : -1);
  store.set((s) => ({ year: clamped, asked: s.asked + 1 }));
}
/** The clock has come to rest here. */
export function keepYear(year: number): void { store.set({ year }); }

/** Satellite or Atlas, kept for the next visit. */
export function wear(atlas: boolean): void {
  store.set({ atlas });
  try { localStorage.setItem("atlas.look", atlas ? "atlas" : "satellite"); } catch { /* private window */ }
}

/** Playing leaves a story: its card would go on talking about a year long gone. */
export function togglePlay(): void {
  const s = store.get();
  store.set(s.playing ? { playing: false } : { playing: true, story: null, page: null, opening: false, selection: s.followed ? s.selection : null });
}

export function select(selection: Selection | null): void {
  store.set(selection ? { selection, page: null, opening: false } : { selection });
}

/** Opens a page of our own, or closes it if it is the one that is open. */
export function openPage(page: Page | null): void {
  store.set((s) => ({ page: s.page === page ? null : page, selection: null, story: null, commandOpen: false, opening: false }));
}

export function toggleLayer(id: LayerId): void {
  const layers = { ...store.get().layers, [id]: !store.get().layers[id] };
  store.set({ layers });
}

export function startStory(id: string): void {
  store.set({ story: { id, index: 0 }, playing: false, compareYear: null, commandOpen: false, page: null, opening: false, followed: null });
}

export function stopStory(): void {
  store.set({ story: null });
}

/** Move by one stop; running off either end leaves the story. */
export function stepStory(delta: number, length: number): void {
  const st = store.get().story;
  if (!st) return;
  const next = st.index + delta;
  if (next < 0) return;
  if (next >= length) { store.set({ story: null, selection: null, page: "stories" }); return; }
  store.set({ story: { id: st.id, index: next } });
}

export function setCompareYear(year: number): void {
  store.set({ compareYear: Math.max(MIN_YEAR, Math.min(MAX_YEAR, Math.round(year))) || 1 });
}

/** Two years worth holding side by side, offered when the split opens. */
export const PAIRS: { a: number; b: number; what: string; lng: number; lat: number; zoom: number }[] = [
  { a: 1914, b: 1920, what: "Before and after the First World War", lng: 22, lat: 47, zoom: 3.4 },
  { a: 1938, b: 1950, what: "Before and after the Second World War", lng: 20, lat: 50, zoom: 3.4 },
  { a: 1946, b: 1950, what: "India before and after partition", lng: 79, lat: 23, zoom: 3.6 },
  { a: 1945, b: 1975, what: "Africa before and after independence", lng: 18, lat: 4, zoom: 2.7 },
  { a: 1200, b: 1280, what: "Before and after the Mongols", lng: 85, lat: 42, zoom: 2.6 },
  { a: 1490, b: 1600, what: "The Americas before and after Spain came", lng: -80, lat: 5, zoom: 2.4 },
];

export function comparePair(p: { a: number; b: number }): void {
  setYear(p.a);
  store.set({ compareYear: p.b, playing: false, story: null, selection: null, page: null, followed: null, opening: false });
}

export function toggleCompare(): void {
  if (store.get().compareYear !== null) { store.set({ compareYear: null }); return; }
  comparePair(PAIRS[0]);
}

export function follow(label: string, from: number, to: number, who?: Entity): void {
  store.set({ followed: { label, from, to, who } });
}
export function unfollow(): void {
  store.set({ followed: null, playing: false, call: null });
}

let hush = 0;
export function say(said: string): void {
  window.clearTimeout(hush);
  store.set({ said });
  hush = window.setTimeout(() => store.set({ said: null }), 2600);
}
