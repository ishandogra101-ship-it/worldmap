/**
 * Playing history.
 *
 * All of history runs past without a stop, and the big changes are named as they
 * go by. One state or one life stops at each of its own. The changes come from
 * data/shifts.json, which only compares two years of our own map; see
 * scripts/app/shifts.py.
 */
import { getJson, keep } from "../data/fetch";
import { store, type Call, type Followed, type Speed } from "../app/store";
import { clock, PLAY } from "./clock";
import { LAST, placeOf } from "./prepared";
import { mapController } from "../map/HistoricalMap";
import { roughDistance, seenFrom } from "../util";

type Shift = [year: number, what: "falls" | "after" | "new" | "takes", who: string, from: string, size: number, lng: number, lat: number];
export const loadShifts = keep(() => getJson<Shift[]>("data/shifts.json"));

const PACE: Record<Speed, number> = { slow: 1, normal: 1.6, fast: 3 };
const STOP = 3000;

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
    const f = placeOf(s[0]);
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
  if (f) return pick(all.filter((s) => s[2] === f.label || s[3] === f.label), placeOf(f.from), placeOf(f.to), 0.5, 14);
  return pick(all, 0, LAST, 3, 40);
}

/** Runs until paused or done. Returns the way to stop it. */
export function play(): () => void {
  let stopped = false, wait = 0;
  const f = store.get().followed, pace = PACE[store.get().speed];
  const done = () => store.set(f?.who ? { playing: false, followed: null, selection: { kind: "entity", entity: f.who } } : { playing: false });
  const pause = (ms: number) => new Promise<void>((go) => { wait = window.setTimeout(go, ms); });

  // the globe turns to each change by itself, until the reader turns it
  let steer = true;
  const m = mapController.map;
  const mine = (e: { originalEvent?: unknown }) => { if (e.originalEvent) steer = false; };
  m?.on("dragstart", mine);
  m?.on("zoomstart", mine);
  let unhear = () => {};

  const all = async () => {
    const calls = await callsFor(null);
    if (stopped) return;
    if (clock.pos >= LAST - 0.01) await clock.travel(-3000, 1200);
    if (stopped) return;
    let from = clock.pos, since = 0;
    clock.run(PLAY * pace);
    unhear = clock.listen((c) => {
      if (stopped) return;
      const now = performance.now(), call = calls.filter((x) => placeOf(x.year) > from && placeOf(x.year) <= c.pos).pop();
      from = c.pos;
      if (call) { since = now; store.set({ call }); } else if (since && now - since > 4200) { since = 0; store.set({ call: null }); }
      if (!c.moving) window.setTimeout(() => { if (!stopped) done(); });
    });
  };
  const one = async (f: Followed) => {
    const calls = await callsFor(f), lo = placeOf(f.from), hi = placeOf(f.to);
    if (stopped) return;
    if (clock.pos < lo - 0.02 || clock.pos >= hi - 0.02) await clock.travel(f.from, 700);
    // short lives are not over in a blink, long states do not take all day
    const each = Math.max(f.who ? 7000 : 9000, Math.min(26_000, ((hi - lo) / PLAY) * 1000)) / Math.max(hi - lo, 0.01) / pace;
    for (const call of [...calls.filter((c) => placeOf(c.year) >= clock.pos - 0.01), null]) {
      if (stopped) return;
      const to = call ? call.year : f.to;
      await clock.travel(to, Math.abs(placeOf(to) - clock.pos) * each);
      if (stopped || !call) break;
      store.set({ call });
      if (steer && call.lng !== undefined && call.lat !== undefined) mapController.turnTo(call.lng, call.lat, 900);
      await pause((STOP + call.text.length * 14) / pace);
    }
    if (!stopped) done();
  };
  void (f ? one(f) : all());
  return () => {
    stopped = true;
    unhear();
    clock.halt();
    window.clearTimeout(wait);
    m?.off("dragstart", mine);
    m?.off("zoomstart", mine);
    store.set({ call: null });
  };
}
