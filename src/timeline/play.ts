/**
 * Playing history.
 *
 * The year moves along the timeline at an even pace and stops for a moment at
 * the big changes, which are read out. They come from data/shifts.json, which
 * only compares two years of our own map; see scripts/app/shifts.py.
 */
import { getJson, keep } from "../data/fetch";
import { store, setYear, MAX_YEAR, MIN_YEAR, type Call, type Followed, type Speed } from "../app/store";
import { fracToYear, yearToFrac } from "./timeScale";
import { mapController } from "../map/HistoricalMap";
import { roughDistance, seenFrom } from "../util";

type Shift = [year: number, what: "falls" | "after" | "new" | "takes", who: string, from: string, size: number, lng: number, lat: number];
export const loadShifts = keep(() => getJson<Shift[]>("data/shifts.json"));

/** All of history takes this long at normal speed, without the stops. */
const SWEEP = 80_000;
export const PACE: Record<Speed, number> = { slow: 0.45, normal: 1, fast: 2.4 };
const STOP = 1500;

const the = (n: string) => (/\b(Empire|Kingdom|Dynasty|Sultanate|Caliphate|Republic|Union|Khanate|Horde|Confederation|Confederacy|States|Emirate|Shogunate|Raj|Protectorate|Crown|Duchy|Principality|Federation|Commonwealth|League|Order|Company|Viceroyalty|Netherlands|Reich)\b/i.test(n) && !/^(the|al|house)\b/i.test(n) && !/['’]s? /.test(n) ? `the ${n}` : n);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const stems = (n: string) => n.split(" ").filter((w) => w.length > 4 && !/^(Empire|Kingdom|Dynasty|Sultanate|Caliphate|Republic|Federated|State)$/.test(w)).map((w) => w.slice(0, 5));
/** The same country under another name: "Empire of Brazil" and "Brazilian Republic". */
const kin = (a: string, b: string) => stems(a).some((x) => stems(b).includes(x));

export function sayShift([, what, who, from]: Shift): string {
  const a = the(who), b = the(from);
  return cap(what === "falls" ? `${a} takes all of ${b}` : what === "after" ? kin(who, from) ? `${b} becomes ${a}` : `${a} replaces ${b}` : what === "new" ? `${a} appears where ${b} was` : `${a} takes land from ${b}`);
}

/** A new name on much the same land is often the same state under a new label, so it counts for less. */
const weight = (s: Shift) => s[4] * (s[1] === "takes" ? 0.6 : s[1] === "after" ? (kin(s[2], s[3]) ? 0.12 : 0.35) : 1);

/** The biggest changes, spread out so that no stretch is all stops. */
function pick(all: Shift[], lo: number, hi: number, apart: number, most: number): Call[] {
  const got: { f: number; s: Shift }[] = [];
  for (const s of [...all].sort((a, b) => weight(b) - weight(a))) {
    const f = yearToFrac(s[0]);
    if (f < lo || f > hi || got.some((g) => Math.abs(g.f - f) < apart)) continue;
    got.push({ f, s });
    if (got.length >= most) break;
  }
  return got.sort((a, b) => a.f - b.f).map(({ s }) => ({ year: s[0], text: sayShift(s), lng: s[5], lat: s[6] }));
}

async function callsFor(f: Followed | null): Promise<Call[]> {
  if (f?.who) {
    const e = f.who, from = e.kind === "ruler" ? e.born ?? e.startYear : e.startYear, age = (y: number) => y - from - (from < 0 && y > 0 ? 1 : 0);
    const life = e.kind === "ruler" ? e.born !== undefined && !e.lifeApprox && !e.lifeVague : e.kind === "figure" && !e.approx && !e.vague && e.placeRole !== "died";
    const near = store.get().entities
      .filter((o) => o.kind === "event" && o.id !== e.id && o.startYear > e.startYear && o.startYear < e.endYear && !o.approx)
      .map((o) => ({ o, w: o.prominence - Math.min(45, Math.sqrt(roughDistance(o, e)) * (o.wide ? 0 : 1)) }))
      .sort((a, b) => b.w - a.w);
    const out: Call[] = [], gap = Math.max(2, (e.endYear - e.startYear) / 11);
    for (const { o } of near) {
      if (out.length >= 7) break;
      if (out.every((c) => Math.abs(c.year - o.startYear) >= gap)) out.push({ year: o.startYear, text: `${life ? `Aged ${age(o.startYear)}. ` : ""}${o.name}`, lng: o.wide ? undefined : o.lng, lat: o.wide ? undefined : o.lat });
    }
    const start: Call = { year: seenFrom(e), text: e.kind === "ruler" ? `${e.name} takes power` : e.place && e.placeRole === "born" ? `Born in ${e.place}` : `${e.name}`, lng: e.lng, lat: e.lat };
    const end: Call | null = e.ongoing ? null : { year: e.endYear, text: e.kind === "ruler" ? "The end of the reign" : life ? `Dies at about ${age(e.endYear)}` : "Dies" };
    return [start, ...out.sort((a, b) => a.year - b.year), ...(end ? [end] : [])];
  }
  const all = await loadShifts().catch(() => [] as Shift[]);
  if (f) return pick(all.filter((s) => s[2] === f.label || s[3] === f.label), yearToFrac(f.from), yearToFrac(f.to), 0.004, 14);
  return pick(all, 0, 1, 0.0085, 90);
}

/** Runs until paused or done. Returns the way to stop it. */
export function play(): () => void {
  let stopped = false, raf = 0, wait = 0;
  const f = store.get().followed;
  const lo = f ? yearToFrac(f.from) : 0, hi = f ? yearToFrac(f.to) : 1;
  const span = Math.max(hi - lo, 1e-5);
  const whole = f ? Math.max(SWEEP * span, f.who ? 7_000 : 9_000) : SWEEP;
  // held as a place on the track: reading it back from the whole year would lose the part of a year gained in each frame
  let pos = yearToFrac(store.get().year);
  if (pos < lo || pos >= hi - 1e-9) pos = lo;

  // the globe turns to each change by itself, until the reader turns it
  let steer = true;
  const m = mapController.map;
  const mine = (e: { originalEvent?: unknown }) => { if (e.originalEvent) steer = false; };
  m?.on("dragstart", mine);
  m?.on("zoomstart", mine);

  void callsFor(f).then((calls) => {
    if (stopped) return;
    let next = calls.findIndex((c) => yearToFrac(c.year) >= pos - 1e-9);
    if (next < 0) next = calls.length;
    let last = performance.now();
    const frame = (now: number) => {
      if (stopped) return;
      const pace = PACE[store.get().speed];
      pos += (Math.min(now - last, 100) / whole) * span * pace;
      last = now;
      const call = calls[next];
      if (call && pos >= yearToFrac(call.year)) {
        next++;
        pos = Math.max(pos, yearToFrac(call.year));
        setYear(call.year);
        store.set({ call });
        if (steer && call.lng !== undefined && call.lat !== undefined) mapController.turnTo(call.lng, call.lat, 900 / Math.sqrt(pace));
        wait = window.setTimeout(() => { last = performance.now(); raf = requestAnimationFrame(frame); }, (STOP + call.text.length * 14) / pace);
        return;
      }
      if (pos >= hi) {
        setYear(f ? f.to : MAX_YEAR);
        store.set(f?.who ? { playing: false, followed: null, selection: { kind: "entity", entity: f.who } } : { playing: false });
        return;
      }
      setYear(Math.max(MIN_YEAR, fracToYear(pos)));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(wait);
    m?.off("dragstart", mine);
    m?.off("zoomstart", mine);
    store.set({ call: null });
  };
}
