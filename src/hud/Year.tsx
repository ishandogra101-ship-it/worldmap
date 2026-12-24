import { useEffect, useRef, useState } from "react";
import { MAX_YEAR, MIN_YEAR, setCompareYear, setYear, store, toggleCompare, togglePlay, unfollow, useAtlas } from "../app/store";
import { SkyYear } from "../sky/SameSky";
import { Clock, clock } from "../timeline/clock";
import { gap, holdTime } from "../timeline/hand";
import { play } from "../timeline/play";
import { placeOf } from "../timeline/prepared";
import { formatYear } from "../util";

/** "500 BCE", "500 bc", "-500", "ad 117", "117 CE", "1492". Null when it is not a year on the map. */
export function readYear(text: string): number | null {
  const m = /^(ad|ce)?\s*([-−])?\s*(\d{1,4})\s*(b\.?\s?c\.?\s?(?:e\.?)?|a\.?d\.?|c\.?e\.?)?$/i.exec(text.trim());
  if (!m) return null;
  const y = Number(m[3]) * (m[2] || /^b/i.test(m[4] ?? "") ? -1 : 1);
  return y !== 0 && y >= MIN_YEAR && y <= MAX_YEAR ? y : null;
}

type Side = "a" | "b";

/** The year, large, and under it the dial that changes it. */
export default function Year() {
  const sky = useAtlas((s) => s.sky), two = useAtlas((s) => s.compareYear !== null), playing = useAtlas((s) => s.playing), followed = useAtlas((s) => s.followed), call = useAtlas((s) => s.call);
  const [side, setSide] = useState<Side>("a");
  // the second year has a clock of its own while there are two maps
  const other = useRef<Clock | null>(null);
  if (two && !other.current) other.current = new Clock(store.get().compareYear!, setCompareYear);
  if (!two) other.current = null;
  useEffect(() => { if (!two) setSide("a"); }, [two]);
  useEffect(() => store.subscribe(() => { const y = store.get().compareYear, c = other.current; if (c && y !== null && y !== c.year && !c.moving) c.go(y); }), []);
  useEffect(() => (playing ? play() : undefined), [playing, followed]);
  // the arrow keys change the year wherever the focus is, unless something there needs them
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const s = store.get(), el = e.target as HTMLElement;
      if (s.sky || s.commandOpen || s.aboutOpen || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (el.closest?.("input, textarea, select, [role=separator], [role=slider]:not(.dial__dial), [role=listbox], [contenteditable]")) return;
      const by: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, PageUp: 100, PageDown: -100 };
      const c = side === "b" && other.current ? other.current : clock;
      if (by[e.key]) { e.preventDefault(); store.set({ playing: false, opening: false }); c.step(by[e.key], e.repeat); }
      else if (el.classList?.contains("dial__dial") && (e.key === "Home" || e.key === "End")) { e.preventDefault(); store.set({ playing: false }); c.go(e.key === "Home" ? MIN_YEAR : MAX_YEAR); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [side]);

  if (sky) return <SkyYear r={sky} />;
  const live = side === "b" && other.current ? other.current : clock;
  return (
    <div className={`dial ${two ? "dial--two" : ""}`}>
      {playing && <p className="dial__call" aria-live="polite">{call?.text}</p>}
      {(followed || two) && (
        <div className="dial__row">
          {followed && <button onClick={unfollow}>Stop playing {followed.label}</button>}
          {two && <button onClick={toggleCompare}>Back to one map</button>}
        </div>
      )}
      <div className="dial__years">
        <Big clock={clock} side="a" on={two && side === "a"} pick={() => setSide("a")} />
        {two && other.current && <Big clock={other.current} side="b" on={side === "b"} pick={() => setSide("b")} />}
        {!two && (
          <button className="dial__play" aria-label={playing ? "Pause" : followed ? `Play ${followed.label}` : "Play through time"} onClick={togglePlay}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{playing ? <path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /> : <path d="M8 5.200v13.600a.7.7 0 0 0 1.050.6l11.100-6.800a.7.7 0 0 0 0-1.200L9.050 4.600A.7.7 0 0 0 8 5.200z" />}</svg>
          </button>
        )}
      </div>
      <Dial key={side} clock={live} side={side} />
    </div>
  );
}

/** The year in large figures. A tap lets you type one. */
function Big({ clock, side, on, pick }: { clock: Clock; side: Side; on: boolean; pick: () => void }) {
  const [typing, setTyping] = useState(false), box = useRef<HTMLButtonElement | null>(null);
  // written straight to the page: at sixty times a second there is no time to ask React
  useEffect(() => {
    if (typing) return;
    let was = 0;
    return clock.listen(({ year }) => {
      const el = box.current;
      if (!el || year === was) return;
      was = year;
      el.firstElementChild!.textContent = String(Math.abs(year));
      el.lastElementChild!.textContent = year < 0 ? "BCE" : year < 1000 ? "CE" : "";
      el.setAttribute("aria-label", `${side === "a" ? "Year" : "Second year"} ${formatYear(year)}. Type another`);
    });
  }, [clock, typing, side]);
  const to = (y: number) => { store.set({ playing: false }); if (side === "a") setYear(y); else setCompareYear(y); };
  if (typing) return <Typed year={clock.year} label={side === "a" ? "Year" : "Second year"} done={(y) => { setTyping(false); if (y !== null) to(y); }} />;
  return <button className={`dial__year ${on ? "is-on" : ""}`} ref={box} onClick={() => { pick(); setTyping(true); }}><b /><small /></button>;
}

function Typed({ year, label, done }: { year: number; label: string; done: (y: number | null) => void }) {
  const [text, setText] = useState(""), [wrong, setWrong] = useState(false);
  const over = useRef(false);
  const finish = (y: number | null) => { if (!over.current) { over.current = true; done(y); } };
  return (
    <form className="dial__form" onSubmit={(e) => { e.preventDefault(); const y = readYear(text); if (y === null) setWrong(true); else finish(y); }}>
      <input className="dial__type" autoFocus value={text} placeholder={formatYear(year)} aria-label={label} aria-invalid={wrong} aria-describedby="year-help" autoComplete="off" spellCheck={false} enterKeyHint="go" maxLength={9}
        onChange={(e) => { setText(e.target.value); setWrong(false); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); } }}
        onBlur={() => finish(readYear(text))} />
      <span className="dial__help" id="year-help" role={wrong ? "alert" : undefined}>{wrong ? "Type a year from 3000 BCE to 2024" : "Like 500 BCE or 1492"}</span>
    </form>
  );
}

/** Every mark is ten years, or twenty before 1000 BCE. */
const TICKS: [number, number][] = [];
for (let y = MIN_YEAR; y <= 2020; y += y < -1000 ? 20 : 10) TICKS.push([placeOf(y || 1), y || 1]);
const NAMED: [number, string][] = [-3000, -2500, -2000, -1500, -1000, -800, -600, -400, -200, 1, 200, 400, 600, 800, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1850, 1900, 1950, 2000].map((y) => [placeOf(y), formatYear(y)]);
const H = 58;

/** The marks move along under a pointer that stays still. */
function Dial({ clock, side }: { clock: Clock; side: Side }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const atlas = useAtlas((s) => s.atlas);
  useEffect(() => {
    const el = ref.current, g = el?.getContext("2d");
    if (!el || !g) return;
    let w = 0, pos = 0, ink = "", hit = "", halo = "", drawn = 0;
    const size = () => {
      const d = Math.min(2, window.devicePixelRatio || 1);
      w = el.clientWidth;
      el.width = Math.round(w * d); el.height = H * d;
      g.setTransform(d, 0, 0, d, 0, 0);
      const c = getComputedStyle(el);
      ink = c.getPropertyValue("--ink").trim(); hit = c.getPropertyValue("--hit").trim(); halo = c.getPropertyValue("--halo").trim();
      draw();
    };
    const draw = () => {
      const G = gap(), fade = (x: number) => Math.max(0, 1 - Math.abs((x - w / 2) / (w / 2)) ** 2.4);
      g.clearRect(0, 0, w, H);
      g.textAlign = "center"; g.lineCap = "round"; g.font = "500 13.5px Geist, system-ui, sans-serif";
      g.lineJoin = "round"; g.fillStyle = ink;
      // a line, and round it a little of the ground colour, so that it reads over desert and snow too
      const line = (x: number, y: number, long: number, colour: string, wide: number, seen: number) => {
        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + long);
        g.globalAlpha = seen * 0.5; g.strokeStyle = halo; g.lineWidth = wide + 3; g.stroke();
        g.globalAlpha = seen; g.strokeStyle = colour; g.lineWidth = wide; g.stroke();
      };
      for (const [t, y] of TICKS) {
        const x = w / 2 + (t - pos) * G;
        if (x < 0 || x > w) continue;
        const near = Math.exp(-(((x - w / 2) / 26) ** 2)), big = y % 100 === 0 || y === 1;
        line(x, 8, (big ? 15 : 8) + near * 5, ink, 1.6, Math.min(1, fade(x) * (big ? 0.85 : 0.45) + near * 0.2));
      }
      for (const [t, l] of NAMED) {
        const x = w / 2 + (t - pos) * G;
        if (x < 14 || x > w - 14) continue;
        g.globalAlpha = fade(x) * 0.6; g.strokeStyle = halo; g.lineWidth = 4; g.strokeText(l, x, 48);
        g.globalAlpha = fade(x) * 0.9; g.fillText(l, x, 48);
      }
      line(w / 2, 4, 26, hit, 2.6, 1);
    };
    size();
    const look = new ResizeObserver(size);
    look.observe(el);
    void document.fonts?.ready.then(size);
    const stop = clock.listen((c) => {
      pos = c.pos;
      draw();
      if (c.year !== drawn) { drawn = c.year; el.setAttribute("aria-valuenow", String(c.year)); el.setAttribute("aria-valuetext", formatYear(c.year)); }
    });
    const letGo = holdTime(el, clock, { begin: () => store.set({ playing: false, opening: false }), held: (on) => el.classList.toggle("is-held", on) });
    return () => { look.disconnect(); stop(); letGo(); };
  }, [clock, atlas]);
  return <canvas className="dial__dial" ref={ref} id="year" tabIndex={0} role="slider" aria-label={side === "a" ? "Year" : "Second year"} aria-valuemin={MIN_YEAR} aria-valuemax={MAX_YEAR} aria-valuenow={clock.year} aria-valuetext={formatYear(clock.year)} aria-description="The left and right arrow keys move one year, page up and page down a hundred." />;
}
