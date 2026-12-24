import { useEffect, useState } from "react";
import { select, setYear, store, useAtlas, type Game as Play } from "../app/store";
import { recall, remember, useMem } from "../app/kept";
import { shareText } from "../app/link";
import { mapController } from "../map/HistoricalMap";
import { NAME } from "../name";
import { formatYear } from "../util";
import Sheet from "../panels/Sheet";
import { today } from "./day";
import YEARS from "./years.json";
import type { Entity } from "../types";

const TRIES = 6;
/** How near counts as right. Old borders are known less closely, and change more slowly. */
export const near = (y: number) => (y >= 1900 ? 3 : y >= 1800 ? 5 : y >= 1500 ? 10 : y >= 1000 ? 25 : y >= 0 ? 50 : 100);
const right = (g: Play, guess: number) => Math.abs(guess - g.year) <= near(g.year);
const heat = (g: Play, guess: number) => { const d = Math.abs(guess - g.year) / near(g.year); return d <= 1 ? 3 : d <= 4 ? 2 : d <= 14 ? 1 : 0; };
const WORD = ["Cold", "Warm", "Hot"], SQUARE = ["🟦", "🟨", "🟥", "🟩"];

const ALL = store.get().layers;
let before = ALL;

export function openGame(): void {
  const day = today(), done = recall().days[day] !== undefined;
  before = store.get().layers;
  store.set({
    game: { day, year: YEARS[((day % YEARS.length) + YEARS.length) % YEARS.length], guesses: recall().tries?.day === day ? recall().tries!.list : [], done, pick: 1500 },
    selection: null, page: null, story: null, here: null, compareYear: null, playing: false, followed: null, opening: false, commandOpen: false, hover: null,
    layers: { ...ALL, sites: false, rulers: false, figures: false, events: false },
  });
  setYear(store.get().game!.year);
  mapController.home(20, 25);
}
export function closeGame(): void {
  store.set({ game: null, layers: before });
}

/** Today's puzzle: a map with its year hidden. The same one for everybody, with no server behind it. */
export default function Game() {
  const g = useAtlas((s) => s.game);
  return g ? <Sheet id={`game${g.day}`} label="Puzzle of the day" onClose={closeGame}>{g.done ? <Over g={g} /> : <Guess g={g} />}</Sheet> : null;
}

function Trail({ g }: { g: Play }) {
  return (
    <ol className="game__trail" aria-live="polite">
      {g.guesses.map((y, i) => {
        const h = heat(g, y);
        return <li key={i} className={`heat${h}`}><b>{formatYear(y)}</b><span>{h === 3 ? "Right" : `${WORD[h]}. It is ${y < g.year ? "later" : "earlier"}.`}</span></li>;
      })}
    </ol>
  );
}

function Guess({ g }: { g: Play }) {
  const left = TRIES - g.guesses.length;
  const guess = () => {
    const guesses = [...g.guesses, g.pick], won = right(g, g.pick), done = won || guesses.length >= TRIES;
    remember({ tries: { day: g.day, list: guesses }, ...(done ? { days: { ...recall().days, [g.day]: won ? guesses.length : 0 } } : {}) });
    store.set({
      game: { ...g, guesses, done },
      layers: done ? before : { ...store.get().layers, ...(guesses.length >= 2 ? { rulers: true } : {}), ...(guesses.length >= 4 ? { figures: true } : {}) },
    });
  };
  return (
    <div className="page game">
      <h2 className="page__title">What year is this?</h2>
      <p className="page__lead">
        {g.guesses.length === 0 ? "Turn the globe and look at the borders. Then drag the timeline to your guess."
          : g.guesses.length === 2 ? "A clue: the rulers of that year are on the map now."
          : g.guesses.length === 4 ? "One more clue: other people alive that year."
          : `${left} ${left === 1 ? "guess" : "guesses"} left.`}
      </p>
      <Trail g={g} />
      <button className="btn game__go" onClick={guess} disabled={g.guesses.includes(g.pick)}>Guess {formatYear(g.pick)}</button>
      <p className="page__fine">Within {near(g.year)} years counts as right today. Everybody gets the same map, and a new one comes at midnight.</p>
    </div>
  );
}

export function streak(days: Record<number, number>, day = today()): number {
  let n = 0;
  for (let d = days[day] === undefined ? day - 1 : day; days[d]; d--) n++;
  return n;
}

function Over({ g }: { g: Play }) {
  const { days } = useMem();
  const won = (days[g.day] ?? 0) > 0, n = streak(days, g.day);
  const news = useBig(g.year);
  const text = `${NAME}, puzzle ${g.day}\n${g.guesses.map((y) => SQUARE[heat(g, y)]).join("")} ${won ? days[g.day] : "X"}/${TRIES}`;
  return (
    <div className="page game">
      <h2 className="page__title">{won ? (days[g.day] === 1 ? "First try!" : "You got it") : "Not this time"}</h2>
      <p className="page__lead">It is {formatYear(g.year)}.{n > 1 ? ` You have solved ${n} days in a row.` : ""}</p>
      <Trail g={g} />
      <div className="sheet__actions">
        <button className="btn" onClick={() => void shareText(text, window.location.origin + window.location.pathname + "#puzzle")}>Share your score</button>
        <button className="btn btn--quiet" onClick={() => { closeGame(); store.set({ page: "year" }); }}>Look around {formatYear(g.year)}</button>
      </div>
      {news.length > 0 && <>
        <h3 className="page__h">What was going on</h3>
        {news.map((e) => <button key={e.id} className="erow" onClick={() => { closeGame(); select({ kind: "entity", entity: e }); mapController.frameEntity(e); }}><span className="erow__name">{e.name}</span><span className="erow__years">{formatYear(e.startYear)}</span></button>)}
      </>}
      <Tomorrow />
    </div>
  );
}

function useBig(year: number): Entity[] {
  const all = useAtlas((s) => s.entities);
  return all.filter((e) => e.kind === "event" && Math.abs(e.startYear - year) <= 8 && e.prominence > 45).sort((a, b) => b.prominence - a.prominence).slice(0, 4);
}

function Tomorrow() {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 30_000); return () => window.clearInterval(t); }, []);
  const now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), m = Math.max(1, Math.ceil((+next - +now) / 60_000));
  return <p className="page__fine">The next one comes in {m >= 60 ? `${Math.floor(m / 60)} h ` : ""}{m % 60} min.</p>;
}
