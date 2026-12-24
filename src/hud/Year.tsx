import { useEffect, useRef, useState } from "react";
import { MAX_YEAR, MIN_YEAR, setCompareYear, setYear, store, toggleCompare, togglePlay, unfollow, useAtlas } from "../app/store";
import { recall, remember, useMem } from "../app/kept";
import { SkyYear } from "../sky/SameSky";
import { play } from "../timeline/play";
import { fracToYear, yearToFrac } from "../timeline/timeScale";
import { formatYear, still } from "../util";

/**
 * How far the hand goes for all five thousand years. The centuries we know more
 * about are given more of it; see timeScale.ts.
 */
const REACH = () => (window.innerWidth < 700 ? 1500 : 2600);
/** Fewer pixels than this is a tap. */
const TAP = 6;

/** "500 BCE", "500 bc", "-500", "ad 117", "117 CE", "1492". Null when it is not a year on the map. */
export function readYear(text: string): number | null {
  const m = /^(ad|ce)?\s*([-−])?\s*(\d{1,4})\s*(b\.?\s?c\.?\s?(?:e\.?)?|a\.?d\.?|c\.?e\.?)?$/i.exec(text.trim());
  if (!m) return null;
  const y = Number(m[3]) * (m[2] || /^b/i.test(m[4] ?? "") ? -1 : 1);
  return y !== 0 && y >= MIN_YEAR && y <= MAX_YEAR ? y : null;
}

/** The year, and the only way to change it: drag it, tap it and type, or use the arrow keys. */
export default function Year() {
  const sky = useAtlas((s) => s.sky), other = useAtlas((s) => s.compareYear), playing = useAtlas((s) => s.playing), followed = useAtlas((s) => s.followed), call = useAtlas((s) => s.call);
  useEffect(() => (playing ? play() : undefined), [playing, followed]);
  if (sky) return <SkyYear r={sky} />;
  return (
    <div className={`dial ${other !== null ? "dial--two" : ""}`}>
      {playing && <p className="dial__call" aria-live="polite">{call?.text}</p>}
      <div className="dial__years">
        <Dial side="a" />
        {other !== null && <Dial side="b" />}
      </div>
      {(playing || followed || other !== null) && (
        <div className="dial__row">
          {(playing || followed) && <button onClick={togglePlay}>{playing ? "Pause" : "Go on"}</button>}
          {followed && <button onClick={unfollow}>Stop playing {followed.label}</button>}
          {other !== null && <button onClick={toggleCompare}>Back to one map</button>}
        </div>
      )}
    </div>
  );
}

function Dial({ side }: { side: "a" | "b" }) {
  const year = useAtlas((s) => (side === "a" ? s.year : s.compareYear ?? s.year));
  const quiet = useAtlas((s) => s.playing || s.compareYear !== null || s.followed !== null);
  const { travelled } = useMem();
  const [typing, setTyping] = useState<string | null>(null), [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement | null>(null), wasTyping = useRef(false);
  const hand = useRef<{ x: number; from: number; at: number; last: number; t: number; speed: number; moved: boolean } | null>(null);
  const glide = useRef(0), dragged = useRef(false);

  const to = (y: number) => { store.set({ playing: false }); if (side === "a") setYear(y); else setCompareYear(y); };
  const stop = () => { cancelAnimationFrame(glide.current); glide.current = 0; };
  useEffect(() => stop, []);
  // hand the keyboard back to the year when typing is over
  useEffect(() => {
    if (wasTyping.current && typing === null) box.current?.focus({ preventScroll: true });
    wasTyping.current = typing !== null;
  }, [typing]);

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    stop();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const at = yearToFrac(year);
    hand.current = { x: e.clientX, from: at, at, last: e.clientX, t: e.timeStamp, speed: 0, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const h = hand.current;
    if (!h) return;
    if (!h.moved) {
      if (Math.abs(e.clientX - h.x) < TAP) return;
      h.moved = true;
      h.x = e.clientX; // begin from here, so that the year does not jump over the first few pixels
      setHeld(true);
      if (!recall().travelled) remember({ travelled: true });
    }
    const dt = e.timeStamp - h.t;
    if (dt > 0) h.speed = 0.7 * h.speed + 0.3 * ((e.clientX - h.last) / dt);
    h.last = e.clientX; h.t = e.timeStamp;
    h.at = Math.min(1, Math.max(0, h.from + (e.clientX - h.x) / REACH()));
    to(fracToYear(h.at));
  };
  const up = (e: React.PointerEvent) => {
    const h = hand.current;
    hand.current = null;
    if (!h) return;
    dragged.current = h.moved;
    if (!h.moved) return;
    // let go in the middle of a swing: it runs on a little and comes to rest
    let v = e.timeStamp - h.t > 80 ? 0 : h.speed, at = h.at, last = performance.now();
    if (still() || Math.abs(v) < 0.12) { setHeld(false); return; }
    const run = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      at = Math.min(1, Math.max(0, at + (v * dt) / REACH()));
      v *= Math.exp(-dt / 420);
      to(fracToYear(at));
      if (Math.abs(v) < 0.02 || at === 0 || at === 1) { stop(); setHeld(false); } else glide.current = requestAnimationFrame(run);
    };
    glide.current = requestAnimationFrame(run);
  };
  const key = (e: React.KeyboardEvent) => {
    const by: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 100, PageDown: -100 };
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (by[e.key]) { e.preventDefault(); stop(); const n = by[e.key] * (e.shiftKey ? 10 : 1), y = year + n; to(year < 0 && y >= 0 ? y + 1 : year > 0 && y <= 0 ? y - 1 : y); }
    else if (e.key === "Home") { e.preventDefault(); to(MIN_YEAR); }
    else if (e.key === "End") { e.preventDefault(); to(MAX_YEAR); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTyping(""); }
    else if (/^\d$/.test(e.key)) { e.preventDefault(); setTyping(e.key); }
  };

  const label = side === "a" ? "Year" : "Second year";
  if (typing !== null) return <Typed start={typing} year={year} label={label} done={(y) => { if (y !== null) to(y); setTyping(null); }} />;
  return (
    <div className={`dial__one ${held ? "is-held" : ""}`}>
      <div className="dial__year" id={side === "a" ? "year" : undefined} ref={box} role="slider" tabIndex={0} aria-label={label} aria-valuemin={MIN_YEAR} aria-valuemax={MAX_YEAR} aria-valuenow={year} aria-valuetext={formatYear(year)}
        aria-description="Arrow keys move one year. Press Enter to type a year."
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={() => { if (!dragged.current) setTyping(""); }} onKeyDown={key}>{formatYear(year)}</div>
      <div className="dial__under" aria-hidden="true">
        {!quiet && !travelled && <span className="dial__hint">drag to travel in time</span>}
        <span className="dial__line"><i style={{ left: `${yearToFrac(year) * 100}%` }} /></span>
      </div>
    </div>
  );
}

function Typed({ start, year, label, done }: { start: string; year: number; label: string; done: (y: number | null) => void }) {
  const [text, setText] = useState(start), [wrong, setWrong] = useState(false);
  const over = useRef(false);
  const finish = (y: number | null) => { if (!over.current) { over.current = true; done(y); } };
  return (
    <form className="dial__one" onSubmit={(e) => { e.preventDefault(); const y = readYear(text); if (y === null) setWrong(true); else finish(y); }}>
      <input className="dial__type" autoFocus value={text} placeholder={formatYear(year)} aria-label={label} aria-invalid={wrong} aria-describedby="year-help" autoComplete="off" spellCheck={false} enterKeyHint="go" maxLength={9}
        onChange={(e) => { setText(e.target.value); setWrong(false); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); } }}
        onBlur={() => finish(readYear(text))} />
      <div className="dial__under" id="year-help" role={wrong ? "alert" : undefined}><span className="dial__hint">{wrong ? "Type a year from 3000 BCE to 2024" : "like 500 BCE or 1492"}</span></div>
    </form>
  );
}
