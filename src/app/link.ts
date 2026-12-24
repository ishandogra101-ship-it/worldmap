/**
 * The link to what is on screen, and the browser's Back button.
 *
 * Everything needed to come back is kept in the part after the #, so a copied
 * link opens the same year, place, zoom and panel. Opening something is a step
 * that Back undoes. Moving the globe or the year is not: that only updates the
 * step you are on.
 */
import { NAME } from "../name";
import { mapController } from "../map/HistoricalMap";

import { loadFor } from "../data/entities";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { loadSnapshot } from "../map/borders";
import { showState } from "../map/goTo";
import { goHere } from "../here/go";
import { formatYear } from "../util";
import { say, select, setYear, startStory, store, type AtlasState, type Page } from "./store";
import type { Entity } from "../types";

type Kept = Pick<AtlasState, "year" | "selection" | "page" | "story" | "compareYear" | "here"> & { at?: [number, number, number] };

const kept = new Map<number, Kept>();
let step = 0;
/** true while a step is being put back, so that it is not recorded as a new one */
let applying = false;

const round = (n: number, d: number) => Number(n.toFixed(d));

/** What counts as another step. */
function key(s: AtlasState): string {
  const c = s.selection;
  const sel = !c ? "" : c.kind === "entity" ? c.entity.id : c.kind === "polity" ? `${c.group}/${c.name}` : c.kind === "people" ? c.people.name : c.kind === "place" ? `${c.name}${c.lng}` : `${c.kind}`;
  return [sel, s.page, s.story && `${s.story.id}${s.story.index}`, s.compareYear !== null, s.here && `${s.here.lng},${s.here.lat}`].join("|");
}

export function hash(): string {
  const s = store.get(), m = mapController.map, q: string[] = [`year=${s.year}`];
  const put = (k: string, v: string | number) => q.push(`${k}=${encodeURIComponent(v).replace(/%2C/g, ",").replace(/%20/g, "+")}`);
  if (m) { const c = m.getCenter(); put("at", [round(c.lat, 2), round(c.lng, 2), round(m.getZoom(), 1)].join(",")); }
  const c = s.selection;
  if (c?.kind === "entity") put("who", c.entity.id);
  else if (c?.kind === "polity") { put("state", c.name); put("spot", [round(c.lat, 2), round(c.lng, 2)].join(",")); }
  else if (c?.kind === "place") { put("town", c.name); put("spot", [round(c.lat, 3), round(c.lng, 3)].join(",")); }
  if (s.story) put("story", `${s.story.id},${s.story.index + 1}`);
  if (s.compareYear !== null) put("and", s.compareYear);
  if (s.here) { put("here", s.here.name); put("spot", [round(s.here.lat, 3), round(s.here.lng, 3)].join(",")); }
  else if (s.page && s.page !== "saved") put("page", s.page);
  if (s.sky) return "#same-sky";
  return `#${q.join("&")}`;
}

function snap(): Kept {
  const { year, selection, page, story, compareYear, here } = store.get(), m = mapController.map, c = m?.getCenter();
  return { year, selection, page, story, compareYear, here: here && { ...here, running: false }, at: c && m ? [c.lng, c.lat, m.getZoom()] : undefined };
}

export const canGoBack = () => step > 0;
export const goBack = () => window.history.back();

export function startLinks(): () => void {
  step = (window.history.state as { step?: number } | null)?.step ?? 0;
  let last = key(store.get()), timer = 0, stepping = false;
  const write = () => {
    timer = 0;
    if (applying || store.get().playing || store.get().here?.running) return;
    if (stepping) { stepping = false; step++; for (const k of kept.keys()) if (k > step) kept.delete(k); window.history.pushState({ step }, "", hash()); }
    else window.history.replaceState({ step }, "", store.get().opening ? window.location.pathname + window.location.search : hash());
    kept.set(step, snap());
  };
  const soon = (ms: number) => { window.clearTimeout(timer); timer = window.setTimeout(write, ms); };
  const unsub = store.subscribe(() => {
    const s = store.get(), k = key(s);
    if (applying) { last = k; return; }
    if (k !== last) { last = k; stepping = true; soon(60); }
    else soon(stepping ? 60 : 500);
  });
  const moved = () => { if (!applying && !stepping) soon(500); };
  const wait = window.setInterval(() => { if (mapController.map) { window.clearInterval(wait); mapController.map.on("moveend", moved); } }, 200);
  const back = (e: PopStateEvent) => {
    window.clearTimeout(timer); stepping = false;
    const was = (e.state as { step?: number } | null)?.step;
    step = was ?? step + 1; // no number: a link was pasted into this same tab
    const k = was === undefined ? undefined : kept.get(step);
    if (k) {
      applying = true;
      const { at, ...rest } = k;
      store.set({ ...rest, playing: false, followed: null, call: null, opening: false, commandOpen: false, aboutOpen: false, sky: null });
      last = key(store.get());
      applying = false;
      if (at) mapController.flyTo(at[0], at[1], at[2]);
    } else void open(window.location.hash);
  };
  window.addEventListener("popstate", back);
  kept.set(step, snap());
  return () => { unsub(); window.removeEventListener("popstate", back); window.clearInterval(wait); window.clearTimeout(timer); mapController.map?.off("moveend", moved); };
}

const pair = (v?: string | null) => { const n = (v ?? "").split(",").map(Number); return n.length >= 2 && n.every(Number.isFinite) ? n : null; };

/** Opens a link. Returns false when there is nothing in it. `first`: the page has only just opened, so be there and do not fly there. */
export async function open(text: string, first = false): Promise<boolean> {
  const q = new URLSearchParams(text.replace(/^#/, ""));
  const year = Number(q.get("year"));
  if (!q.get("year") || !Number.isInteger(year)) return false;
  setYear(year);
  store.set({ opening: false });
  const at = pair(q.get("at")), spot = pair(q.get("spot"));
  const look = () => { if (at) mapController.flyTo(at[1], at[0], at[2] ?? 4, first); };
  look();
  const story = q.get("story")?.split(",");
  if (story) { startStory(story[0]); store.set({ story: { id: story[0], index: Math.max(0, Number(story[1] ?? 1) - 1) } }); return true; }
  const other = Number(q.get("and"));
  if (q.get("and") && Number.isInteger(other)) store.set({ compareYear: other || 1 });
  if (q.get("here") && spot) { await goHere(spot[1], spot[0], q.get("here")!, true); return true; }
  if (q.get("town") && spot) select({ kind: "place", name: q.get("town")!, region: "", people: 0, lng: spot[1], lat: spot[0] });
  else if (q.get("state")) await openState(q.get("state")!, spot).catch(() => {});
  else if (q.get("who")) { const e = await person(q.get("who")!, year, at); if (e) select({ kind: "entity", entity: e }); }
  else if (["year", "stories", "here", "more", "far"].includes(q.get("page") ?? "")) store.set({ page: q.get("page") as Page });
  look();
  return true;
}

export async function person(id: string, year: number, at: number[] | null): Promise<Entity | null> {
  for (let n = 0; n < 40; n++) {
    const e = store.get().entities.find((x) => x.id === id);
    if (e) return e;
    if (n === 1) await loadFor([year], at ? { west: at[1] - 6, east: at[1] + 6, south: at[0] - 6, north: at[0] + 6, zoom: Math.max(4, at[2] ?? 4) } : null).then((l) => { if (l) store.set({ entities: l }); });
    await new Promise((r) => window.setTimeout(r, 250));
  }
  return null;
}

async function openState(name: string, spot: number[] | null): Promise<void> {
  if (!spot && (await showState(name, store.get().year))) return;
  const file = nearestSnapshot(await loadManifest(), store.get().year);
  const { fc, byGroup } = await loadSnapshot(file.file);
  const f = fc.features.find((x) => x.properties?.__name === name || x.properties?.__group === name);
  const p = f && byGroup.get(String(f.properties!.__group));
  if (!p) return;
  select({ kind: "polity", name, group: p.group, color: p.color, tier: p.tier, area: p.area, lng: spot?.[1] ?? p.lng, lat: spot?.[0] ?? p.lat, snapshotYear: file.year,
    subjectTo: f.properties!.SUBJECTO ? String(f.properties!.SUBJECTO) : undefined });
}

/** What the screen shows, in a few words. */
export function headline(): string {
  const s = store.get(), c = s.selection, when = formatYear(s.year);
  const what = s.here ? `Who held ${s.here.name}, from 3000 BCE to now`
    : s.compareYear !== null ? `The world in ${when} and in ${formatYear(s.compareYear)}`
    : c?.kind === "entity" ? c.entity.name : c?.kind === "polity" ? `${c.name} in ${when}` : c?.kind === "people" ? `${c.people.name} in ${when}` : c?.kind === "place" ? `${c.name} in ${when}` : `The world in ${when}`;
  return `${what}. ${NAME}`;
}

export async function shareText(text: string, url?: string): Promise<void> {
  if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ text, url }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url ? `${text}\n${url}` : text); say("Copied. Paste it anywhere."); }
  catch { window.prompt("Copy this", url ? `${text} ${url}` : text); }
}
export const share = () => shareText(headline(), window.location.origin + window.location.pathname + hash());
