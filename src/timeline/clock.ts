/**
 * Where in time the globe is.
 *
 * The year in the store is a promise: the map, the names and the panels all
 * keep to it. The clock is what moves between two such years. While it moves,
 * nothing is fetched and no list of people is read: the globe mixes prepared
 * pictures and the dial turns. The new year goes into the store only when the
 * clock has come to rest.
 */
import { keepYear, store } from "../app/store";
import { MAX_YEAR, MIN_YEAR, still } from "../util";
import { LAST, placeOf, yearOf } from "./prepared";

/** How quickly the globe follows the hand, how soon a swing dies away, and how fast playing goes, in steps a second. */
const FOLLOW = 10, DIE = 2.4;
export const PLAY = 1.05;
/** A move shorter than this is simply made: one year on the arrow keys is no journey. */
const SMALL = 0.22;

export class Clock {
  pos: number;
  year: number;
  moving = false;
  held = false;
  private aim: number;
  private speed = 0;
  private running = 0;
  private trip: { from: number; to: number; since: number; ms: number; done: () => void } | null = null;
  private raf = 0;
  private last = 0;
  private ears = new Set<(c: Clock) => void>();

  /** `keep` is told each year the clock comes to rest on. */
  constructor(year: number, private keep: (year: number) => void) {
    this.year = year;
    this.pos = this.aim = placeOf(year);
  }

  listen(f: (c: Clock) => void): () => void { this.ears.add(f); f(this); return () => { this.ears.delete(f); }; }
  private tell(): void { this.ears.forEach((f) => f(this)); }
  private wake(): void { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private clamp = (p: number) => Math.max(0, Math.min(LAST, p));

  /** Travel to a year. `more` says that others will follow at once, as when a key is held down. */
  go(year: number, more = false): void {
    if (year === this.year && !this.moving) return;
    this.free();
    this.running = this.speed = 0;
    this.held = false;
    this.aim = placeOf(year);
    if (still() || document.hidden || (!more && !this.moving && Math.abs(this.aim - this.pos) < SMALL)) { this.pos = this.aim; this.settle(); return; }
    this.moving = true;
    this.wake();
  }
  /** One year on or back, from where it is going. */
  step(by: number, more: boolean): void { const y = yearOf(this.aim) + by, was = y - by; this.go(Math.max(MIN_YEAR, Math.min(MAX_YEAR, was < 0 && y >= 0 ? y + 1 : was > 0 && y <= 0 ? y - 1 : y)), more); }
  /** Travel to a year at an even pace. Resolves on arrival, or when something else takes over. */
  travel(year: number, ms: number): Promise<void> {
    this.free();
    this.running = this.speed = 0;
    if (still() || ms < 30) { this.go(year); return Promise.resolve(); }
    this.moving = true;
    return new Promise((done) => { this.trip = { from: this.pos, to: placeOf(year), since: performance.now(), ms, done }; this.wake(); });
  }
  /** Go on by itself, so many steps a second. */
  run(steps: number): void { this.free(); this.held = false; this.speed = 0; this.aim = this.pos; this.running = steps; this.moving = true; this.wake(); }
  /** Stop where it is. A journey somebody else has begun is left alone. */
  halt(): void { if (!this.running && !this.trip) return; this.running = 0; this.free(); this.aim = placeOf(yearOf(this.pos)); this.wake(); }

  grab(): void { this.free(); this.running = 0; this.speed = 0; this.aim = this.pos; this.held = true; }
  /** The hand has moved this many steps, in so many milliseconds. */
  pull(steps: number, ms: number): void {
    this.aim = this.clamp(this.aim + steps);
    this.speed = 0.65 * this.speed + (0.35 * steps * 1000) / Math.max(4, ms);
    this.moving = true;
    this.wake();
    this.rest(600);
  }
  private quiet = 0;
  /** A hand that holds still for a moment has found its year. */
  private rest(ms: number): void {
    window.clearTimeout(this.quiet);
    const found = () => { if (this.held && this.moving) { this.pos = this.aim; this.speed = 0; this.settle(); } };
    // on a slow device the page can stop for that long while the hand goes on: what it did meanwhile is heard first
    this.quiet = window.setTimeout(() => { this.quiet = window.setTimeout(found, 200); }, ms);
  }
  /** Let go. A swing carries on and slows down gently. */
  drop(rested: boolean): void { this.held = false; window.clearTimeout(this.quiet); if (rested || still()) this.speed = 0; if (this.moving) this.wake(); }
  /** The wheel turns it on a little. */
  nudge(steps: number): void { this.free(); this.running = 0; this.speed = 0; this.aim = this.clamp(this.aim + steps); this.moving = true; this.wake(); }

  private free(): void { const t = this.trip; this.trip = null; t?.done(); }

  private settle(): void {
    this.moving = false;
    this.year = yearOf(this.pos);
    this.pos = this.aim = placeOf(this.year);
    this.tell();
    this.keep(this.year);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    const dt = Math.min(0.05, Math.max(0, now - this.last) / 1000);
    this.last = now;
    if (this.trip) {
      const t = this.trip, k = Math.min(1, (now - t.since) / t.ms), s = k * k * (3 - 2 * k);
      this.pos = this.aim = t.from + (t.to - t.from) * s;
      if (k >= 1) { this.trip = null; this.settle(); t.done(); return; }
    } else {
      if (this.running) {
        this.aim = this.clamp(this.aim + dt * this.running);
        if (this.aim >= LAST) this.running = 0;
      } else if (!this.held) {
        this.aim = this.clamp(this.aim + this.speed * dt);
        this.speed *= Math.exp(-dt * DIE);
        if (Math.abs(this.speed) < 0.12) { this.speed = 0; this.aim = placeOf(yearOf(this.aim)); }
      }
      this.pos += (this.aim - this.pos) * (still() ? 1 : 1 - Math.exp(-dt * FOLLOW));
      if (Math.abs(this.aim - this.pos) < 0.0006) this.pos = this.aim;
      if (!this.running && !this.held && !this.speed && this.pos === this.aim) { this.settle(); return; }
    }
    this.year = yearOf(this.pos);
    this.tell();
    // a hand that holds the dial still needs no more frames until it moves again
    if (!this.held || this.pos !== this.aim) this.wake();
  };
}

/** The one the globe follows. */
export const clock = new Clock(store.get().year, keepYear);
let asked = 0;
// a search, a link or a story asks for a year: the clock goes there, even in the middle of a swing
store.subscribe(() => { const s = store.get(); if (s.asked !== asked) { asked = s.asked; clock.go(s.year); } });
