import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { say, setYear, store, useAtlas, type Clue, type SkyRound } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { portrait } from "../data/faces";
import { asset, formatYear } from "../util";
import Sheet from "../panels/Sheet";
import Marks from "./Marks";
import { gap, hint, loadLives, moon, PUZZLE, suggest, wind, type Hint, type Life } from "./lives";
import { TRY } from "./try";

const TRIES = 5, STARS = 5;
const CLUES: { id: Clue; ask: string }[] = [
  { id: "field", ask: "What they did" },
  { id: "event", ask: "Something they lived through" },
  { id: "face", ask: "A blurred portrait" },
  { id: "initials", ask: "Their initials" },
];
const Z = PUZZLE, S = Z.shown, T = Z.stranger;
const home: [number, number] = S.seat ? [S.seat[0], S.seat[1]] : [S.lng, S.lat], light: [number, number] = [T.lng, T.lat];
const big = (id: string) => asset(`meet/${id}.webp`);
const wiki = (t: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;
/** Whole years from one exact day to another. */
const whole = (a: number[], b: number[]) => gap(a[0], b[0]) - (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2]) ? 1 : 0);
const later = (a: number[], b: number[]) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
const TOGETHER = whole(later(S.born, T.born) ? S.born : T.born, later(S.died, T.died) ? T.died : S.died);
const n = (v: number, one: string) => `${v.toLocaleString("en-US")} ${one}${v === 1 ? "" : "s"}`;

const ALL = store.get().layers;
let before = ALL;

export function openSky(): void {
  before = ALL;
  store.set({
    sky: { guesses: [], clues: [], over: false, won: false },
    game: null, selection: null, page: null, story: null, here: null, compareYear: null, playing: false, followed: null, opening: false, commandOpen: false, hover: null,
    layers: { ...ALL, sites: false, rulers: false, figures: false, events: false, cities: false },
  });
  setYear(Z.year);
}
export function closeSky(): void {
  store.set({ sky: null, layers: before });
}
function explore(): void {
  closeSky();
  setYear(Z.year);
  store.set({ page: "year" });
}

/** The big year, and how old the person shown was in it. */
export function SkyYear({ r }: { r: SkyRound }) {
  if (r.over) return null;
  return (
    <div className="year year--sky">
      <div className="year__big">{formatYear(Z.year)}</div>
      <p>{S.name} turns {gap(S.born[0], Z.year)} this year. The light is where the stranger was born.</p>
    </div>
  );
}

export default function SameSky() {
  const r = useAtlas((s) => s.sky);
  const [all, setAll] = useState<Life[] | null>(null), [lost, setLost] = useState(false);
  const on = r !== null;
  useEffect(() => { if (on) loadLives().then(setAll, () => setLost(true)); }, [on]);
  const byId = useMemo(() => new Map(all?.map((p) => [p.id, p])), [all]);
  const guesses = useMemo(() => (r?.guesses ?? []).flatMap((id) => byId.get(id) ?? []), [r?.guesses, byId]);
  const over = !!r?.over;
  useLayoutEffect(() => {
    if (!on) return;
    let t = 0;
    const go = () => { if (mapController.map) mapController.frameBoth(home, light, over ? 2200 : 1600); else t = window.setTimeout(go, 100); };
    go();
    return () => window.clearTimeout(t);
  }, [on, over]);
  if (!r) return null;
  return (
    <>
      <Marks light={light} shown={{ at: home, name: S.name, face: `portraits/${S.id}.jpg` }} guesses={guesses} over={over} />
      {over ? <Meet r={r} guesses={guesses} /> : <Sheet id="sky" label="Same Sky" onClose={closeSky}><Play r={r} all={all} lost={lost} guesses={guesses} /></Sheet>}
    </>
  );
}

const stars = (r: SkyRound) => STARS - r.clues.length;

function Stars({ left }: { left: number }) {
  return (
    <span className="stars" role="img" aria-label={`${n(left, "star")} left`}>
      {Array.from({ length: STARS }, (_, i) => <svg key={i} viewBox="0 0 24 24" className={i < left ? "" : "is-spent"}><path d="M12 1.800 15.100 8.600 22.500 9.400 17 14.400 18.500 21.700 12 18 5.500 21.700 7 14.400 1.500 9.400 8.900 8.600Z" /></svg>)}
    </span>
  );
}

function Face({ id, name, least }: { id: string; name: string; least?: number }) {
  const p = portrait(`portraits/${id}.jpg`, least);
  return <span className="tinyface"><img src={p.src} alt="" title={name} style={p.style as React.CSSProperties} onError={(e) => { e.currentTarget.remove(); }} /></span>;
}

function Play({ r, all, lost, guesses }: { r: SkyRound; all: Life[] | null; lost: boolean; guesses: Life[] }) {
  const left = TRIES - r.guesses.length;
  const guess = (p: Life) => {
    const list = [...r.guesses, p.id], won = p.id === T.id;
    store.set({ sky: { ...r, guesses: list, won, over: won || list.length >= TRIES } });
  };
  return (
    <div className={`page same ${guesses.length ? "same--on" : ""}`}>
      <div className="same__who">
        <span className="same__pic"><img src={big(S.id)} alt={`Portrait of ${S.name}`} /></span>
        <div>
          <h2 className="page__title">{S.name}</h2>
          <p>{S.what.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())}. Lived {S.born[0]} to {S.died[0]}.</p>
        </div>
      </div>
      <p className="same__ask">Somebody just as famous was alive at the same time, far away. Who was born where the light is?</p>
      <Guess all={all} lost={lost} not={new Set([...r.guesses, S.id])} onPick={guess} />
      <p className="same__left"><b>{n(left, "guess").replace("guesss", "guesses")} left</b><Stars left={stars(r)} /></p>
      <Lives guesses={guesses} />
      <Clues r={r} />
      <button className="year__all same__give" onClick={() => store.set({ sky: { ...r, over: true, won: false } })}>Give up and show me</button>
    </div>
  );
}

function Guess({ all, lost, not, onPick }: { all: Life[] | null; lost: boolean; not: Set<string>; onPick: (p: Life) => void }) {
  const [typed, setTyped] = useState(""), [at, setAt] = useState(0);
  const id = useId(), list = useMemo(() => (all ? suggest(all, typed, not) : []), [all, typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLInputElement | null>(null);
  const take = (p: Life) => {
    setTyped(""); setAt(0); onPick(p);
    // on a phone the keyboard goes away, so that what the guess taught can be read
    if (window.matchMedia("(pointer: coarse)").matches) { box.current?.blur(); window.setTimeout(() => document.querySelector(".same__guess")?.scrollIntoView({ block: "start" }), 60); }
    else box.current?.focus();
  };
  const open = typed.trim().length > 1;
  return (
    <div className="same__guess">
      <input
        ref={box} type="text" value={typed} placeholder="Type a name" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
        role="combobox" aria-label="Who is the stranger?" aria-expanded={open && list.length > 0} aria-controls={`${id}l`} aria-activedescendant={open && list[at] ? `${id}${at}` : undefined} aria-autocomplete="list"
        onChange={(e) => { setTyped(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.length) setAt((at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length); }
          else if (e.key === "Enter" && list[at]) { e.preventDefault(); take(list[at]); }
          else if (e.key === "Escape" && typed) { e.stopPropagation(); setTyped(""); }
        }}
      />
      {open && (
        <ul className="same__list" id={`${id}l`} role="listbox">
          {list.map((p, i) => (
            <li key={p.id} id={`${id}${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onClick={() => take(p)} onPointerMove={() => setAt(i)}>
              {p.face ? <Face id={p.id} name={p.name} /> : <span className="tinyface" />}<span><b>{p.name}</b><small>{p.what}</small></span>
            </li>
          ))}
          {!list.length && <li className="same__none">{lost ? "The list of names did not load. Check your connection." : all ? "Nobody by that name here. Try another spelling, or someone better known." : "Getting the names…"}</li>}
        </ul>
      )}
    </div>
  );
}

const about = (p: Life) => (p.about ? "about " : "");
const place = (y: number, lo: number, hi: number) => `${((gap(lo, y) / gap(lo, hi)) * 100).toFixed(2)}%`;

/** Every life so far, on one line of time. The gold band is the life of the person shown. */
function Lives({ guesses }: { guesses: Life[] }) {
  const lo = Math.min(S.born[0], ...guesses.map((g) => g.born)) - 8, hi = Math.max(S.died[0], T.born[0] + 40, ...guesses.map((g) => g.died)) + 8;
  const w = (a: number, b: number) => ({ left: place(a, lo, hi), width: `${((gap(a, b) / gap(lo, hi)) * 100).toFixed(2)}%` });
  return (
    <div className="lives">
      <span className="lives__band" style={w(S.born[0], S.died[0])} />
      <div className="lives__row lives__row--shown">
        <p><b>{S.name}</b><span>{S.born[0]} to {S.died[0]}</span></p>
        <div className="lives__line"><i className="bar bar--shown" style={w(S.born[0], S.died[0])} /></div>
      </div>
      {guesses.length > 0 && (
        <div className="lives__row lives__row--unknown">
          <p><b>The stranger</b><span>born {T.born[0]}</span></p>
          <div className="lives__line"><i className="bar bar--unknown" style={{ left: place(T.born[0], lo, hi), right: 0 }} /></div>
        </div>
      )}
      <ol aria-live="polite" reversed>
        {guesses.map((g, i) => ({ g, i, h: hint(g, Z) })).reverse().map(({ g, i, h }) => (
          <li key={g.id} className="lives__row">
            <p><em>{i + 1}</em><b>{g.name}</b><span>{about(g)}{spell(g.born, g.died)}</span></p>
            <div className="lives__line">
              <i className="bar" style={w(g.born, g.died)} />
              {h.shared > 0 && <i className="bar bar--both" style={w(Math.max(g.born, S.born[0]), Math.min(g.died, S.died[0]))} />}
            </div>
            <Hints g={g} h={h} />
          </li>
        ))}
      </ol>
    </div>
  );
}
const spell = (a: number, b: number) => (a < 0 && b > 0 ? `${formatYear(a)} to ${b} CE` : a < 0 ? `${-a} to ${formatYear(b)}` : `${a} to ${formatYear(b)}`);

function Hints({ g, h }: { g: Life; h: Hint }) {
  const a = about(g), km = h.km < 50 ? h.km : h.km < 1000 ? Math.round(h.km / 10) * 10 : Math.round(h.km / 100) * 100;
  return (
    <ul className="hints">
      <li>{h.shared > 0 ? <><b>Shared {a}{n(h.shared, "year")}</b> with {S.name}</> : h.shared === 0 ? <><b>Overlapped by less than a year</b> with {S.name}</> : <><b>Missed {S.name}</b> by {a}{n(-h.shared, "year")}</>}</li>
      <li>{h.later === 0 ? <>The stranger was born <b>the same year</b></> : <>The stranger was born <b>{a}{n(Math.abs(h.later), "year")} {h.later > 0 ? "later" : "earlier"}</b></>}</li>
      <li>
        <svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${h.turn}deg` }}><path d="M12 3v18M5 10l7-7 7 7" /></svg>
        {h.km < 20 ? <>Born <b>in the same place</b> as the stranger</> : <>The light is <b>{Math.round(km).toLocaleString("en-US")} km {wind(h.turn)}</b> of {g.place || "there"}</>}
      </li>
    </ul>
  );
}

function Clues({ r }: { r: SkyRound }) {
  const take = (c: Clue) => store.set({ sky: { ...r, clues: [...r.clues, c] } });
  const shown = (c: Clue) => c === "field" ? <b>{T.field ?? T.what}</b>
    : c === "event" ? <><b>{Z.event[0]}</b>, {Z.event[1]}. <a href={wiki(Z.event[2])} target="_blank" rel="noopener noreferrer">Read about it</a></>
    : c === "initials" ? <b className="clues__letters">{T.name.split(" ").map((w) => `${w[0]}.`).join(" ")}</b>
    : <span className="clues__blur"><img src={big(T.id)} alt="A blurred portrait of the stranger" /></span>;
  return (
    <section className="clues">
      <h3 className="page__h">Need a clue?</h3>
      <p className="page__fine">Each one costs a star, not a guess.</p>
      {CLUES.map(({ id, ask }) => r.clues.includes(id)
        ? <div key={id} className="clues__got"><span>{ask}</span>{shown(id)}</div>
        : <button key={id} className="clues__buy" onClick={() => take(id)}>{ask}<Star /></button>)}
    </section>
  );
}
const Star = () => <svg viewBox="0 0 24 24" aria-label="costs one star"><path d="M12 1.800 15.100 8.600 22.500 9.400 17 14.400 18.500 21.700 12 18 5.500 21.700 7 14.400 1.500 9.400 8.900 8.600Z" /></svg>;

/** The ending: both lights, both faces, both lives, and the line that says it. */
function Meet({ r, guesses }: { r: SkyRound; guesses: Life[] }) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const lo = Math.min(S.born[0], T.born[0]), hi = Math.max(S.died[0], T.died[0]);
  const w = (a: number, b: number) => ({ left: place(a, lo, hi), width: `${((gap(a, b) / gap(lo, hi)) * 100).toFixed(2)}%` });
  const from = Math.max(S.born[0], T.born[0]), to = Math.min(S.died[0], T.died[0]);
  const score = r.won ? stars(r) : 0;
  const text = `Same Sky\n${guesses.map((g) => moon(hint(g, Z))).join("")} ${r.won ? `${r.guesses.length}/${TRIES}` : `X/${TRIES}`}\n${"⭐".repeat(score)}${"▫️".repeat(STARS - score)}`;
  const [open, setOpen] = useState(false);
  const share = async () => {
    try { await navigator.clipboard.writeText(text); say("Copied. Paste it anywhere."); } catch { setOpen(true); }
  };
  const [who, age, whose] = Z.line;
  return (
    <section ref={ref} className="meet" tabIndex={-1} aria-label="The answer">
      <figure className="meet__one"><img src={big(S.id)} alt="" /><figcaption><b>{S.name}</b><span>{S.seat?.[2] ?? S.place}</span></figcaption></figure>
      <div className="meet__window" aria-hidden="true" />
      <figure className="meet__two"><img src={big(T.id)} alt="" /><figcaption><b>{T.name}</b><span>{T.place}</span></figcaption></figure>
      <div className="meet__end">
        <p className="meet__line">{who} was {age} when {whose} died.</p>
        <div className="meet__lives" role="img" aria-label={`${S.name} lived ${S.born[0]} to ${S.died[0]}. ${T.name} lived ${T.born[0]} to ${T.died[0]}. Both were alive for ${n(TOGETHER, "year")}.`}>
          <span className="meet__both" style={w(from, to)}><b>{n(TOGETHER, "year")}<small> under the same sky</small></b></span>
          <span className="meet__bar meet__bar--one" style={w(S.born[0], S.died[0])}><i>{S.born[0]}</i><b>{S.name}</b><i>{S.died[0]}</i></span>
          <span className="meet__bar meet__bar--two" style={w(T.born[0], T.died[0])}><i>{T.born[0]}</i><b>{T.name}</b><i>{T.died[0]}</i></span>
        </div>
        <div className="meet__foot">
          <p>{r.won ? <>{r.guesses.length === 1 ? "First guess" : `Guess ${r.guesses.length}`} <Stars left={score} /></> : "Not this time."}</p>
          <button className="btn" onClick={explore}>Explore {formatYear(Z.year)}</button>
          <button className="btn btn--quiet" onClick={() => void share()}>Share your result</button>
          {TRY && <button className="year__all" onClick={openSky}>Play again</button>}
        </div>
        {open && <textarea className="meet__copy" readOnly rows={3} value={text} onFocus={(e) => e.currentTarget.select()} />}
        <p className="meet__from">
          Dates from Wikidata: <a href={`https://www.wikidata.org/wiki/${S.id}`} target="_blank" rel="noopener noreferrer">{S.name}</a>, <a href={`https://www.wikidata.org/wiki/${T.id}`} target="_blank" rel="noopener noreferrer">{T.name}</a>.
          {" "}Portraits by <a href="https://commons.wikimedia.org/wiki/File:%27Jujhar_Singh_Bundela_Kneels_in_Submission_to_Shah_Jahan%27,_painted_by_Bichitr,_c._1630,_Chester_Beatty_Library_%28cropped2%29.jpg" target="_blank" rel="noopener noreferrer">Bichitr</a> and <a href="https://commons.wikimedia.org/wiki/File:Portrait_of_Sir_Isaac_Newton,_1689_%28brightened%29.jpg" target="_blank" rel="noopener noreferrer">Godfrey Kneller</a>, public domain.
        </p>
      </div>
    </section>
  );
}
