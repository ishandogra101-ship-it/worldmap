import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { yearToFrac, fracToYear, buildTicks } from "./timeScale";
import { store, useAtlas, setYear, unfollow, setCompareYear, toggleCompare, togglePlay } from "../app/store";
import { stepToChange } from "./changes";
import { Icon } from "../design/icons";
import { MIN_YEAR, MAX_YEAR, centuryLabel, eraForYear, ERAS, formatYear, yearNumber, yearSuffix } from "../util";

/** A full sweep of history takes this long, measured on the track rather than
 *  in years — so playback moves at a constant visual speed across a non-linear
 *  scale instead of racing through antiquity. */
const SWEEP_MS = 78_000;

/**
 * Whether an era's name fits the span it labels.
 *
 * The test was whether the span covered 7% of the track, which asks nothing
 * about the word. "Modern" needs a third of what "Late Antiquity" does, and at
 * 1440px the band read "LATE ANTIQUI" and "AGE OF REVOLUTI" — words cut
 * mid-letter, which looks like a rendering fault rather than a tight fit. A
 * name that does not fit is dropped; the era's boundary line still marks where
 * it begins and the year scale below says which year that is.
 *
 * 6.5px is one uppercase character at 9px in the UI stack with its 0.06em
 * tracking; the 12 is 5px of left padding and 7px of clearance from the next
 * boundary line.
 */
function fits(name: string, spanPx: number): boolean {
  return spanPx >= name.length * 6.5 + 12;
}

export default function Timeline() {
  const year = useAtlas((s) => s.year);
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
  const era = eraForYear(year);

  // --- playback: advance along the track, not along the years ---
  //
  // Following a realm scopes the sweep to the years it was mapped in, so play
  // watches one empire rise and fall instead of all of history. A short span
  // still gets enough seconds to read rather than flashing past.
  useEffect(() => {
    if (!playing) return;
    const f = store.get().followed;
    const lo = f ? yearToFrac(f.from) : 0;
    const hi = f ? yearToFrac(f.to) : 1;
    const span = Math.max(hi - lo, 1e-4);
    const duration = f ? Math.max(SWEEP_MS * span, 9_000) : SWEEP_MS;

    // Position is held as a fraction of the track. Reading it back out of the
    // year each frame rounds the sub-year step away and stops playback dead
    // wherever the scale is dense, which is most of the last six centuries.
    let pos = yearToFrac(store.get().year);
    if (pos < lo || pos >= hi) pos = lo;

    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      pos += (dt / duration) * span;
      if (pos >= hi) {
        setYear(f ? f.to : MAX_YEAR);
        store.set({ playing: false });
        return;
      }
      setYear(fracToYear(pos));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const seekFromClientX = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const y = fracToYear((clientX - r.left) / r.width);
    if (grabbed.current === "b") setCompareYear(y);
    else setYear(y);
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
    setYear(fracToYear(yearToFrac(store.get().year) + delta * 0.00035));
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
      <div className="timeline__head">
        <div className="timeline__transport">
          <button className="tbtn" onClick={() => stepToChange(-1)} aria-label="Last time the map changed" title="Last time the map changed">
            <Icon name="stepBack" size={15} />
          </button>
          <button
            className="tbtn tbtn--play"
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play through history"}
          >
            <Icon name={playing ? "pause" : "play"} size={16} />
          </button>
          <button className="tbtn" onClick={() => stepToChange(1)} aria-label="Next time the map changes" title="Next time the map changes">
            <Icon name="stepForward" size={15} />
          </button>
        </div>

        <div className="timeline__readout">
          {compareYear === null ? (
            <>
              <div className="timeline__year tnum">
                {yearNumber(year)}<span className="timeline__suffix">{yearSuffix(year)}</span>
              </div>
              <div className="timeline__sub">
                <span>{centuryLabel(year)}, {era.name}</span>
              </div>
            </>
          ) : (
            <>
              <div className="timeline__pair tnum">
                <span>{yearNumber(year)}<span className="timeline__suffix">{yearSuffix(year)}</span></span>
                <span className="timeline__pairRule" aria-hidden="true" />
                <span className="timeline__yearB">
                  {yearNumber(compareYear)}<span className="timeline__suffix">{yearSuffix(compareYear)}</span>
                </span>
              </div>
              <div className="timeline__sub">
                <span>{Math.abs(compareYear - year).toLocaleString("en-US")} years apart</span>
                <button className="timeline__plain" onClick={toggleCompare}>Leave compare</button>
              </div>
            </>
          )}
        </div>

        <div className="timeline__meta">
          {followed && (
            <button className="chip chip--follow" onClick={unfollow}>
              <Icon name="follow" size={12} />
              <span>{followed.label}</span>
              <Icon name="close" size={11} />
            </button>
          )}
        </div>
      </div>

      <div
        className="timeline__track"
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Year"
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
          {ERAS.map((e, i) => {
            const from = Math.max(e.start, MIN_YEAR);
            const to = i + 1 < ERAS.length ? ERAS[i + 1].start : MAX_YEAR;
            const l = yearToFrac(from) * 100;
            const w = (yearToFrac(to) - yearToFrac(from)) * 100;
            return (
              <span
                key={e.id}
                className="tl-era"
                style={{ left: `${l}%`, width: `${w}%` }}
                title={e.name}
              >
                {fits(e.name, (w / 100) * width) && (
                  <span className="tl-era__name">{e.name}</span>
                )}
              </span>
            );
          })}
        </div>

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
