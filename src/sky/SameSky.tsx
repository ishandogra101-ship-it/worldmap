import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { openPage, setYear, store, useAtlas, type Clue, type SkyRound } from "../app/store";
import { recall, remember, useMem } from "../app/kept";
import { mapController } from "../map/HistoricalMap";
import { getJson } from "../data/fetch";
import { formatYear } from "../util";
import Sheet from "../panels/Sheet";
import Marks from "./Marks";
import Meet, { big, focus, Stars, STARS } from "./Meet";
import NameBox from "./NameBox";
import { dayNo, fileNo, streak } from "./day";
import { gap, hint, loadLives, moon, wind, type Hint, type Known, type Life, type Puzzle } from "./lives";
import { TRY, TRY_ROUNDS } from "./try";

export const TRIES = 5;
const CLUES: { id: Clue; ask: string }[] = [
  { id: "field", ask: "What they did" },
  { id: "event", ask: "Something they lived through" },
  { id: "face", ask: "A blurred portrait" },
  { id: "initials", ask: "Their initials" },
];
const wiki = (t: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;
const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;
export const stands = (p: Known): [number, number] => [p.lng, p.lat];
const stars = (r: SkyRound) => STARS - r.clues.length;

const ALL = store.get().layers;
export const QUIET = { ...ALL, sites: false, rulers: false, figures: false, events: false, cities: false };

/** In the copy that is handed out to be tried: the first round not played yet. */
const tryNext = () => Array.from({ length: TRY_ROUNDS }, (_, i) => i + 1).find((i) => !recall().sky[i]) ?? 1;

/** Today's round. The same one for everybody, with no server behind it. */
export function openSky(no = TRY ? tryNext() : dayNo()): void {
  const m = recall(), done = m.sky[no], now = m.now?.no === no ? m.now : undefined;
  store.set({
    sky: { no, z: null, guesses: now?.guesses ?? [], clues: now?.clues ?? [], over: !!done, won: !!done?.guesses },
    selection: null, page: null, story: null, here: null, compareYear: null, playing: false, followed: null, opening: false, commandOpen: false, hover: null, layers: QUIET,
  });
  getJson<Puzzle>(`data/sky/${fileNo(no)}.json`).then((z) => {
    if (store.get().sky?.no !== no) return;
    setYear(z.year);
    store.set((s) => ({ sky: s.sky && { ...s.sky, z } }));
  }, () => store.set((s) => ({ sky: s.sky && { ...s.sky, lost: true } })));
}
export function closeSky(): void {
  store.set({ sky: null, layers: ALL });
}
/** Every change of a round is written down, so that a closed page loses nothing. */
function move(r: SkyRound): void {
  store.set({ sky: r });
  remember({ now: { no: r.no, guesses: r.guesses, clues: r.clues }, ...(r.over ? { sky: { ...recall().sky, [r.no]: { guesses: r.won ? r.guesses.length : 0, stars: r.won ? stars(r) : 0 } } } : {}) });
}

/** The big year, and how old the person shown was in it. */
export function SkyYear({ r }: { r: SkyRound }) {
  if (r.over || !r.z) return null;
  const s = r.z.shown;
  return (
    <div className="year year--sky">
      <div className="year__big">{formatYear(r.z.year)}</div>
      <p>{s.name} turned {gap(s.born[0], r.z.year)} this year. The light is where the stranger was born.</p>
    </div>
  );
}

export function useLives(on = true): [Life[] | null, boolean] {
  const [all, setAll] = useState<Life[] | null>(null), [lost, setLost] = useState(false);
  useEffect(() => { if (on) loadLives().then(setAll, () => setLost(true)); }, [on]);
  return [all, lost];
}

/** Turns the globe so that both places are on it, as soon as there is a globe. */
export function useBoth(a: [number, number] | null, b: [number, number] | null, key: string): void {
  useLayoutEffect(() => {
    if (!a || !b) return;
    let t = 0;
    const go = () => { if (mapController.map) mapController.frameBoth(a, b, 1900); else t = window.setTimeout(go, 100); };
    go();
    return () => window.clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function SameSky() {
  const r = useAtlas((s) => s.sky), z = r?.z ?? null;
  const [all, lost] = useLives(r !== null);
  const byId = useMemo(() => new Map(all?.map((p) => [p.id, p])), [all]);
  const guesses = useMemo(() => (r?.guesses ?? []).flatMap((id) => byId.get(id) ?? []), [r?.guesses, byId]);
  const over = !!r?.over;
  useBoth(z && stands(z.shown), z && [z.stranger.lng, z.stranger.lat], z ? `${r!.no}${over}` : "");
  if (!r) return null;
  if (!z) return <Sheet id="sky" label="Same Sky" onClose={closeSky}><div className="page"><h2 className="page__title">Same Sky</h2><p className="page__lead">{r.lost ? "Today's round did not load. Check your connection, then open it again." : "Getting today's round"}</p></div></Sheet>;
  const marks = <Marks light={[z.stranger.lng, z.stranger.lat]} shown={{ at: stands(z.shown), name: z.shown.name, face: big(z.shown.id), focus: focus(z.shown) }} guesses={guesses} over={over} />;
  if (!over) return <>{marks}<Sheet id={`sky${r.no}`} label="Same Sky" onClose={closeSky}><Play r={r} z={z} all={all} lost={lost} guesses={guesses} /></Sheet></>;
  return <>{marks}<Meet key={r.no} z={z} place="end"><Result r={r} z={z} guesses={guesses} /></Meet></>;
}

function Play({ r, z, all, lost, guesses }: { r: SkyRound; z: Puzzle; all: Life[] | null; lost: boolean; guesses: Life[] }) {
  const left = TRIES - r.guesses.length, s = z.shown;
  const guess = (p: Life) => {
    const list = [...r.guesses, p.id], won = p.id === z.stranger.id;
    move({ ...r, guesses: list, won, over: won || list.length >= TRIES });
  };
  return (
    <div className={`page same ${guesses.length ? "same--on" : ""}`}>
      <div className="same__who">
        <span className="same__pic"><img src={big(s.id)} alt={`Portrait of ${s.name}`} style={{ objectPosition: focus(s) }} /></span>
        <div>
          <h2 className="page__title">{s.name}</h2>
          <p>{s.what.replace(/^(the|an?) /, "").replace(/^./, (c) => c.toUpperCase())}. Lived {spell(s.born[0], s.died[0])}.</p>
        </div>
      </div>
      <p className="same__ask">Somebody else we still talk about was alive at the same time. Who was born where the light is?</p>
      <NameBox all={all} lost={lost} not={new Set([...r.guesses, s.id])} label="Who is the stranger?" placeholder="Type a name" onPick={guess} />
      <p className="same__left"><b>{n(left, "guess", "guesses")} left</b><Stars left={stars(r)} /></p>
      <Lives z={z} guesses={guesses} />
      <Clues r={r} z={z} />
      <button className="year__all same__give" onClick={() => move({ ...r, over: true, won: false })}>Give up and show me</button>
    </div>
  );
}

const about = (p: Life) => (p.about ? "about " : "");
const place = (y: number, lo: number, hi: number) => `${((gap(lo, y) / gap(lo, hi)) * 100).toFixed(2)}%`;
export const spell = (a: number, b: number) => (a < 0 && b > 0 ? `${formatYear(a)} to ${b} CE` : a < 0 ? `${-a} to ${formatYear(b)}` : `${a} to ${formatYear(b)}`);

/** Every life so far, on one line of time. The pale band is the life of the person shown. */
function Lives({ z, guesses }: { z: Puzzle; guesses: Life[] }) {
  const S = z.shown, T = z.stranger;
  // Cleopatra would squash everybody else into a dot: a guess from another age gets an arrow at the edge instead
  const from = Math.min(S.born[0], T.born[0]), to = Math.max(S.died[0], T.born[0] + 40), near = guesses.filter((g) => g.died > from - 120 && g.born < to + 120);
  const lo = Math.min(S.born[0], ...near.map((g) => Math.max(g.born, from - 160)), guesses.length ? from : S.born[0]) - 8, hi = Math.max(to, ...near.map((g) => g.died)) + 8;
  const w = (a: number, b: number) => { const x = Math.max(a, lo); return { left: place(x, lo, hi), width: `${((gap(x, b) / gap(lo, hi)) * 100).toFixed(2)}%` }; };
  return (
    <div className="lives">
      <span className="lives__band" style={w(S.born[0], S.died[0])} />
      <div className="lives__row lives__row--shown">
        <p><b>{S.name}</b><span>{spell(S.born[0], S.died[0])}</span></p>
        <div className="lives__line"><i className="bar bar--shown" style={w(S.born[0], S.died[0])} /></div>
      </div>
      {guesses.length > 0 && (
        <div className="lives__row lives__row--unknown">
          <p><b>The stranger</b><span>born {formatYear(T.born[0])}</span></p>
          <div className="lives__line"><i className="bar bar--unknown" style={{ left: place(T.born[0], lo, hi), right: 0 }} /></div>
        </div>
      )}
      <ol aria-live="polite" reversed>
        {guesses.map((g, i) => ({ g, i, h: hint(g, z) })).reverse().map(({ g, i, h }) => (
          <li key={g.id} className="lives__row">
            <p><em>{i + 1}</em><b>{g.name}</b><span>{about(g)}{spell(g.born, g.died)}</span></p>
            <div className="lives__line">
              {g.died <= lo || g.born >= hi ? <i className={`bar bar--off ${g.born >= hi ? "bar--after" : ""}`} /> : <i className="bar" style={w(g.born, g.died)} />}
              {h.shared > 0 && <i className="bar bar--both" style={w(Math.max(g.born, S.born[0]), Math.min(g.died, S.died[0]))} />}
            </div>
            <Hints g={g} h={h} name={S.name} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function Hints({ g, h, name }: { g: Life; h: Hint; name: string }) {
  const a = about(g), km = h.km < 50 ? h.km : h.km < 1000 ? Math.round(h.km / 10) * 10 : Math.round(h.km / 100) * 100;
  return (
    <ul className="hints">
      <li>{h.shared > 0 ? <><b>Shared {a}{n(h.shared, "year")}</b> with {name}</> : h.shared === 0 ? <><b>Shared less than a year</b> with {name}</> : <><b>Missed {name}</b> by {a}{n(-h.shared, "year")}</>}</li>
      <li>{h.later === 0 ? <>The stranger was born <b>the same year</b></> : <>The stranger was born <b>{a}{n(Math.abs(h.later), "year")} {h.later > 0 ? "later" : "earlier"}</b></>}</li>
      <li>
        <svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${h.turn}deg` }}><path d="M12 3v18M5 10l7-7 7 7" /></svg>
        {h.km < 20 ? <>Born <b>in the same place</b> as the stranger</> : <>The light is <b>{Math.round(km).toLocaleString("en-US")} km {wind(h.turn)}</b> of {g.place || "there"}</>}
      </li>
    </ul>
  );
}

function Clues({ r, z }: { r: SkyRound; z: Puzzle }) {
  const T = z.stranger;
  const shown = (c: Clue) => c === "field" ? <b>{T.field}</b>
    : c === "event" ? <><b>{z.event[0]}</b>, {formatYear(z.event[1])}. <a href={wiki(z.event[2])} target="_blank" rel="noopener noreferrer">Read about it</a></>
    : c === "initials" ? <b className="clues__letters">{T.name.split(/[\s-]+/).filter((w) => /^\p{Lu}/u.test(w)).map((w) => `${w[0]}.`).join(" ")}</b>
    : <span className="clues__blur"><img src={big(T.id)} alt="A blurred portrait of the stranger" style={{ objectPosition: focus(T) }} /></span>;
  return (
    <section className="clues">
      <h3 className="page__h">Need a clue?</h3>
      <p className="page__fine">Each one costs a star, not a guess.</p>
      {CLUES.map(({ id, ask }) => r.clues.includes(id)
        ? <div key={id} className="clues__got"><span>{ask}</span>{shown(id)}</div>
        : <button key={id} className="clues__buy" onClick={() => move({ ...r, clues: [...r.clues, id] })}>{ask}<svg viewBox="0 0 24 24" aria-label="costs one star"><path d="M12 1.8 15.1 8.6 22.5 9.4 17 14.400 18.5 21.7 12 18 5.5 21.7 7 14.400 1.5 9.4 8.9 8.6Z" /></svg></button>)}
    </section>
  );
}

function Result({ r, z, guesses }: { r: SkyRound; z: Puzzle; guesses: Life[] }) {
  const { sky } = useMem(), run = streak(sky, r.no), score = r.won ? stars(r) : 0;
  const link = window.location.origin + window.location.pathname + "#same-sky";
  const text = `Same Sky ${r.no}\n${guesses.map((g) => moon(hint(g, z))).join("")} ${r.won ? r.guesses.length : "X"}/${TRIES}\n${"⭐".repeat(score)}${"▫️".repeat(STARS - score)}`;
  const [copy, setCopy] = useState(false), [said, setSaid] = useState("Share your result");
  const share = async () => {
    const all = TRY ? text : `${text}\n${link}`;
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ text: all }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(all); setSaid("Copied"); window.setTimeout(() => setSaid("Share your result"), 2500); } catch { setCopy(true); }
  };
  return (
    <>
      <div className="meet__foot">
        <p>{r.won ? <>{r.guesses.length === 1 ? "First guess" : `Guess ${r.guesses.length}`} <Stars left={score} /></> : "Not this time."}{run > 1 && <span className="meet__run">{run} days in a row</span>}</p>
        <button className="btn" onClick={() => { closeSky(); setYear(z.year); openPage("year"); }}>Explore {formatYear(z.year)}</button>
        <button className="btn btn--quiet" onClick={() => void share()}>{said}</button>
      </div>
      {copy && <textarea className="meet__copy" readOnly rows={4} value={text} aria-label="Your result, to copy" onFocus={(e) => e.currentTarget.select()} />}
      <div className="meet__more">
        <button className="year__all" onClick={() => { closeSky(); openPage("far"); }}>How far are you from {z.stranger.name}?</button>
        {TRY ? <button className="year__all" onClick={() => openSky(r.no % TRY_ROUNDS + 1)}>Next round</button> : <Tomorrow />}
      </div>
    </>
  );
}

function Tomorrow() {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((x) => x + 1), 30_000); return () => window.clearInterval(t); }, []);
  const now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), m = Math.max(1, Math.ceil((+next - +now) / 60_000));
  return <span>The next stranger comes in {m >= 60 ? `${Math.floor(m / 60)} h ` : ""}{m % 60} min</span>;
}
