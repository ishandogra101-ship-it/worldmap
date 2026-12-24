import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { yearToFrac, fracToYear, buildTicks } from "./timeScale";
import { store, useAtlas, handleYear, moveHandle, setCompareYear } from "../app/store";
import { play } from "./play";
import { AGES, ageOf } from "../look/ages";
import { MIN_YEAR, MAX_YEAR, formatYear } from "../util";

export default function Timeline() {
  const year = useAtlas(handleYear);
  const game = useAtlas((s) => s.game);
  const playing = useAtlas((s) => s.playing);
  const followed = useAtlas((s) => s.followed);
  const compareYear = useAtlas((s) => s.compareYear);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(880);
  const draggingRef = useRef(false);
  /** which of the two handles the current drag is moving */
  const grabbed = useRef<"a" | "b">("a");

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);

  const ticks = useMemo(() => buildTicks(width), [width]);

  const frac = yearToFrac(year);
  const age = ageOf(year);

  useEffect(() => (playing ? play() : undefined), [playing, followed]);

  const seekFromClientX = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const y = fracToYear((clientX - r.left) / r.width);
    if (grabbed.current === "b") setCompareYear(y);
    else moveHandle(y);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    draggingRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    store.set({ playing: false });
    // with the split open there are two handles; grab whichever is nearer
    const cy = store.get().compareYear;
    if (cy === null) {
      grabbed.current = "a";
    } else {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const f = (e.clientX - r.left) / r.width;
      grabbed.current =
        Math.abs(f - yearToFrac(cy)) < Math.abs(f - yearToFrac(store.get().year)) ? "b" : "a";
    }
    seekFromClientX(e.clientX);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    seekFromClientX(e.clientX);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    draggingRef.current = false;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  };

  const onWheel = (e: React.WheelEvent) => {
    const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
    moveHandle(fracToYear(yearToFrac(handleYear(store.get())) + delta * 0.00035));
  };

  // everything that floats above the timeline is placed from its real height
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const tell = () => document.documentElement.style.setProperty("--above", `${Math.round(window.innerHeight - el.getBoundingClientRect().top)}px`);
    const ro = new ResizeObserver(tell);
    ro.observe(el);
    window.addEventListener("resize", tell);
    tell();
    return () => { ro.disconnect(); window.removeEventListener("resize", tell); };
  }, []);

  return (
    <div className="timeline" ref={boxRef}>
      <div
        className="timeline__track"
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={game && !game.done ? "Your guess" : "Year"}
        aria-valuemin={MIN_YEAR}
        aria-valuemax={MAX_YEAR}
        aria-valuenow={year}
        aria-valuetext={formatYear(year)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <div className="tl-eras" aria-hidden="true">
          {AGES.map((a, i) => {
            const l = yearToFrac(a.start) * 100, w = yearToFrac(AGES[i + 1]?.start ?? MAX_YEAR) * 100 - l;
            // the name steps aside when the handle stands on it
            const at = ((frac * 100 - l) / 100) * width, on = at > -8 && at < a.name.length * 8.5 + 14;
            const pad = on ? at + 14 : 9, room = (w / 100) * width - pad + 9;
            return (
              <span key={a.id} className={`tl-era ${a === age ? "is-now" : ""}`} style={{ left: `${l}%`, width: `${w}%`, background: a.color, paddingLeft: pad }}>
                {room > a.name.length * 8 + 16 ? a.name : room > a.short.length * 8 + 12 ? a.short : ""}
              </span>
            );
          })}
        </div>

        {game && !game.done && [
          [0, Math.max(0, ...game.guesses.filter((g) => g < game.year).map(yearToFrac))],
          [Math.min(1, ...game.guesses.filter((g) => g > game.year).map(yearToFrac)), 1],
        ].map(([a, b], i) => b > a && <div key={i} className="tl-out" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />)}

        {followed && (
          <div
            className="tl-followband"
            aria-hidden="true"
            style={{
              left: `${yearToFrac(followed.from) * 100}%`,
              width: `${(yearToFrac(followed.to) - yearToFrac(followed.from)) * 100}%`,
            }}
          />
        )}

        <div className="tl-rail" aria-hidden="true">
          {compareYear === null ? (
            <div className="tl-rail__fill" style={{ width: `${frac * 100}%` }} />
          ) : (
            <div
              className="tl-rail__span"
              style={{
                left: `${Math.min(frac, yearToFrac(compareYear)) * 100}%`,
                width: `${Math.abs(yearToFrac(compareYear) - frac) * 100}%`,
              }}
            />
          )}
        </div>

        <div className="tl-ticks" aria-hidden="true">
          {ticks.map((t) => (
            <span
              key={t.year}
              className={`tl-tick ${t.major ? "is-major" : ""}`}
              style={{ left: `${yearToFrac(t.year) * 100}%` }}
            >
              {t.label && <span className="tl-tick__label tnum">{t.label}</span>}
            </span>
          ))}
        </div>

        <div className="tl-handle" style={{ left: `${frac * 100}%` }} aria-hidden="true">
          <span className="tl-handle__grip" />
        </div>

        {compareYear !== null && (
          <div
            className="tl-handle tl-handle--b"
            style={{ left: `${yearToFrac(compareYear) * 100}%` }}
            aria-hidden="true"
          >
            <span className="tl-handle__grip" />
          </div>
        )}
      </div>
    </div>
  );
}
