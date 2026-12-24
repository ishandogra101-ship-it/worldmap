import { useEffect, useMemo, useState } from "react";
import { comparePair, handleYear, openPage, PAIRS, select, store, toggleCompare, togglePlay, unfollow, useAtlas } from "../app/store";
import { Icon } from "../design/icons";
import { mapController } from "../map/HistoricalMap";
import { stepToChange } from "../timeline/changes";
import { TRY } from "../sky/try";
import { openSky, SkyYear } from "../sky/SameSky";
import Opening from "./Opening";
import { formatYear, spanText, yearNumber } from "../util";
import type { Entity } from "../types";

/** Only what most people would know by name gets a headline. */
const FAMOUS = 68;
/** A war is news in each of its years; something that took a century is not. */
const LONGEST = 12;
const SETTLE_MS = 420;

/** The year, in the biggest letters on the page, and what happened in it. */
export default function Year() {
  const year = useAtlas((s) => s.year);
  const other = useAtlas((s) => s.compareYear);
  const playing = useAtlas((s) => s.playing);
  const page = useAtlas((s) => s.page);
  const followed = useAtlas((s) => s.followed);
  const busy = useAtlas((s) => s.selection !== null || s.story !== null || s.compareYear !== null || s.playing);
  const news = useNews(year);
  const call = useAtlas((s) => s.call);
  const speed = useAtlas((s) => s.speed);
  const opening = useAtlas((s) => s.opening);
  const sky = useAtlas((s) => s.sky);
  const guessing = useAtlas((s) => s.game !== null && !s.game.done);
  const pick = useAtlas(handleYear);
  if (guessing) return <div className="year year--guess"><p>Your guess</p><div className="year__big">{yearNumber(pick)}{pick < 1000 && <small>{pick < 0 ? "BCE" : "CE"}</small>}</div></div>;

  if (sky) return <SkyYear r={sky} />;

  return (
    <div className="year">
      {other === null ? (
        <div className="year__big">{yearNumber(year)}{year < 1000 && <small>{year < 0 ? "BCE" : "CE"}</small>}</div>
      ) : (
        <div className="year__big year__big--two">{formatYear(year)}<span>and</span>{formatYear(other)}</div>
      )}
      {playing && <p className="year__call" aria-live="polite">{call?.text}</p>}
      {opening && <Opening />}
      {news && !busy && !opening && (
        <button className="year__news" onClick={() => { select({ kind: "entity", entity: news }); mapController.frameEntity(news); }}>
          <span>{news.name}</span>
          {news.startYear !== news.endYear && <small>{spanText(news)}</small>}
        </button>
      )}
      {other !== null && <Pairs />}
      {!opening && <div className="year__row">
        <button className="tbtn" onClick={() => stepToChange(-1)} aria-label="Last time the map changed" title="Last time the map changed"><Icon name="stepBack" size={18} /></button>
        <button className="tbtn tbtn--play" onClick={togglePlay} aria-label={playing ? "Pause" : "Play through time"}><Icon name={playing ? "pause" : "play"} size={20} /></button>
        <button className="tbtn" onClick={() => stepToChange(1)} aria-label="Next time the map changes" title="Next time the map changes"><Icon name="stepForward" size={18} /></button>
        {playing ? <div className="speed" role="group" aria-label="Speed">{(["slow", "normal", "fast"] as const).map((v) => <button key={v} aria-pressed={v === speed} onClick={() => store.set({ speed: v })}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
          : other !== null ? <button className="year__all" onClick={toggleCompare}>Leave compare</button>
          : followed ? <button className="year__all" onClick={unfollow}>Stop playing {followed.label}</button>
          : <>{TRY && <button className="year__all" onClick={openSky}>Play the round again</button>}<button className="year__all" aria-expanded={page === "year"} onClick={() => openPage("year")}>Everything in {formatYear(year)}</button></>}
      </div>}
    </div>
  );
}

/** Pairs of years that are worth a look side by side. */
function Pairs() {
  const a = useAtlas((s) => s.year), b = useAtlas((s) => s.compareYear);
  const on = PAIRS.findIndex((p) => p.a === a && p.b === b);
  return (
    <label className="pairs">
      <span>Try</span>
      <select value={on} onChange={(e) => { const p = PAIRS[+e.target.value]; if (p) { comparePair(p); mapController.flyTo(p.lng, p.lat, p.zoom); } }}>
        <option value={-1} disabled>two other years</option>
        {PAIRS.map((p, i) => <option key={i} value={i}>{p.what}</option>)}
      </select>
    </label>
  );
}

/** The best-known thing that happened in this year, once the year stands still. */
function useNews(year: number): Entity | null {
  const entities = useAtlas((s) => s.entities);
  const [settled, setSettled] = useState<number | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(year), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [year]);
  const best = useMemo(() => {
    let top: Entity | null = null, most = 0;
    for (const e of entities) {
      if (e.kind !== "event" || e.prominence < FAMOUS || year < e.startYear || year > e.endYear || e.endYear - e.startYear > LONGEST) continue;
      const rank = e.prominence + (e.startYear === year ? 20 : 0);
      if (rank > most) { top = e; most = rank; }
    }
    return top;
  }, [entities, year]);
  return settled === year ? best : null;
}
