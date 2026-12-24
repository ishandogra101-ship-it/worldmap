import { useEffect, useMemo, useState } from "react";
import { openPage, select, setYear, startStory, store, toggleLayer, useAtlas } from "../app/store";
import { loadCover, peopleIn, type Cover } from "../data/entities";
import { picOf, STORIES } from "../data/stories";
import { mapController } from "../map/HistoricalMap";
import { aliveIn, formatYear, lifeText, seenFrom, spanText } from "../util";
import type { Entity, LayerId, PolitySummary } from "../types";
import { SOUNDS } from "../app/sound";
import { ageOf } from "../look/ages";
import { SkyCredit } from "../hud/Sky";
import Sheet from "./Sheet";
import HerePage from "../here/HerePage";
import { loadToday, type Today } from "../here/today";
import { remember, toggleSaved, useMem } from "../app/kept";
import { open as openLink, share } from "../app/link";
import { openSky } from "../sky/SameSky";
import { streak } from "../sky/day";
import Far from "../sky/Far";
import { startCompare } from "../hud/Top";

export default function Pages() {
  const page = useAtlas((s) => s.page);
  const here = useAtlas((s) => s.here);
  if (!page) return null;
  const close = () => openPage(null);
  if (page === "year") return <Sheet id="year" label="Everything in this year" onClose={close}><YearPage /></Sheet>;
  if (page === "stories") return <Sheet id="stories" label="Stories" onClose={close}><StoriesPage /></Sheet>;
  if (page === "here") return <Sheet id="here" label="What was here?" onClose={() => store.set({ page: null, here: null })} keep={here ? { name: `${here.name}, who held it`, note: "" } : undefined}><HerePage /></Sheet>;
  if (page === "saved") return <Sheet id="saved" label="Yours" onClose={close}><SavedPage /></Sheet>;
  if (page === "far") return <Sheet id="far" label="How far are you?" onClose={close}><Far /></Sheet>;
  return <Sheet id="more" label="More" onClose={close}><MorePage /></Sheet>;
}

const count = (n: number) => n.toLocaleString("en-US");

function openState(p: PolitySummary) {
  const s = store.get();
  select({ kind: "polity", name: p.name, group: p.group, color: p.color, tier: p.tier, area: p.area, lng: p.lng, lat: p.lat, snapshotYear: s.snapshotYear ?? s.year });
  mapController.framePolity(p);
}
function openEntity(e: Entity) {
  if (e.kind === "event") setYear(e.startYear);
  select({ kind: "entity", entity: e });
  mapController.frameEntity(e);
}

/** What the atlas holds for one year. Nothing here is written by hand, so it never says more than the data does. */
function YearPage() {
  const year = useAtlas((s) => s.year);
  const polities = useAtlas((s) => s.polities);
  const entities = useAtlas((s) => s.entities);
  const [cover, setCover] = useState<Cover | null>(null);
  useEffect(() => { void loadCover().then(setCover); }, []);
  const states = useMemo(() => [...polities].sort((a, b) => b.area - a.area), [polities]);
  const { rulers, people, events } = useMemo(() => {
    const best = (l: Entity[]) => l.sort((a, b) => b.prominence - a.prominence);
    const there = entities.filter((e) => seenFrom(e) <= year && year <= e.endYear);
    const ruling = there.filter((e) => e.kind === "ruler"), base = (e: Entity) => e.id.split("#")[0], seen = new Set(ruling.map(base));
    // alive: the figures, and those who had not ruled yet or no longer did
    const others = entities.filter((e) => e.kind === "ruler" && aliveIn(e, year) && !seen.has(base(e)) && !!seen.add(base(e)));
    return {
      rulers: best(ruling),
      people: best([...there.filter((e) => e.kind === "figure"), ...others]),
      events: entities.filter((e) => e.kind === "event" && Math.abs(e.startYear - year) <= 10)
        .sort((a, b) => Math.abs(a.startYear - year) - Math.abs(b.startYear - year) || b.prominence - a.prominence),
    };
  }, [entities, year]);
  return (
    <div className="page">
      <h2 className="page__title">{formatYear(year)}</h2>
      <p className="page__lead">
        {count(polities.length)} {polities.length === 1 ? "state" : "states"} on the map{cover ? `, and ${count(peopleIn(cover, year))} people we know by name` : ""}.
      </p>
      <List title="Biggest states" items={states} row={(p) => (
        <button key={p.group} className="erow" onClick={() => openState(p)}><i className="chip" style={{ background: p.color }} /><span className="erow__name">{p.name}</span></button>
      )} />
      <List title="In power" items={rulers} row={(e) => <PersonRow key={e.id} e={e} />} />
      <List title="Alive" items={people} row={(e) => <PersonRow key={e.id} e={e} life />} />
      <List title="Within ten years" items={events} row={(e) => <PersonRow key={e.id} e={e} />} />
      <h3 className="page__h">What the map shows</h3>
      <ul className="key">
        <li><i className="chip" style={{ background: "#e0321c" }} />A state. Each one keeps its own colour.</li>
        <li><i className="chip" style={{ background: "#d58a45" }} />A people, not a state. Its name is in slanted letters.</li>
        <li><i className="chip chip--soft" />A soft edge: the border is only roughly known.</li>
        <li><i className="chip chip--site" />A yellow dot: a place dated by radiocarbon.</li>
        <li><i className="chip" style={{ background: "#b9733a" }} />Bare land: no source. Click it to see why.</li>
      </ul>
    </div>
  );
}

function PersonRow({ e, life }: { e: Entity; /** a ruler who is not in power is shown by birth and death */ life?: boolean }) {
  return <button className="erow" onClick={() => openEntity(e)}><span className="erow__name">{e.name}</span><span className="erow__years">{(life && lifeText(e)) || spanText(e)}</span></button>;
}

/** The first few, and the rest when asked for. */
function List<T>({ title, items, row }: { title: string; items: T[]; row: (x: T) => React.ReactNode }) {
  const [n, setN] = useState(5);
  if (!items.length) return null;
  return (
    <section>
      <h3 className="page__h">{title}</h3>
      {items.slice(0, n).map(row)}
      {items.length > n && <button className="page__more" onClick={() => setN(n + 40)}>Show more of {count(items.length)}</button>}
    </section>
  );
}

function StoriesPage() {
  const { told } = useMem();
  return (
    <div className="page">
      <h2 className="page__title">Stories</h2>
      <div className="tales">
        {STORIES.map((s) => (
          <button key={s.id} className="tale" onClick={() => startStory(s.id)}>
            <img src={picOf(s, s.cover)} alt="" loading="lazy" />
            <span className="tale__words"><b>{s.title}</b><span>{s.blurb}{told?.includes(s.id) ? ". You have read this one." : ""}</span></span>
          </button>
        ))}
      </div>
      <details className="page__fine"><summary>Who made these pictures</summary>{STORIES.map((s) => { const p = s.stops[s.cover].pic; return p && <p key={s.id}>{s.title}: <a href={p.link} target="_blank" rel="noopener noreferrer">{p.what}. {p.by}</a></p>; })}</details>
    </div>
  );
}

/** What you kept, and how much of the world you have opened. */
function SavedPage() {
  const { saved, seen, sky } = useMem();
  const [today, setToday] = useState<Today | null>(null);
  useEffect(() => { void loadToday().then(setToday).catch(() => {}); }, []);
  const solved = Object.values(sky).filter((d) => d.guesses).length, run = streak(sky);
  return (
    <div className="page">
      <h2 className="page__title">Yours</h2>
      <h3 className="page__h">The world you have opened</h3>
      {today && (
        <>
          <svg className="been" viewBox="-180 -84 360 142" role="img" aria-label={`${seen.length} of ${today.length} countries and territories opened`}>
            {today.map((c) => <path key={c.name} className={seen.includes(c.name) ? "is-on" : ""} d={c.rings.map((r) => `M${r.map(([x, y]) => `${x} ${-y}`).join("L")}Z`).join("")}><title>{c.name}</title></path>)}
          </svg>
          <p className="page__lead"><b>{seen.length}</b> of {today.length} countries and territories. {seen.length === 0 ? "Open anything on the map to start." : "Open something on new ground to colour it in."}</p>
        </>
      )}
      {solved > 0 && <p className="page__lead">{solved} {solved === 1 ? "stranger" : "strangers"} named{run > 1 ? `, ${run} days in a row` : ""}.</p>}
      <h3 className="page__h">Favourites</h3>
      {saved.length === 0 && <p>Nothing yet. Press the heart on any panel to keep it here.</p>}
      {saved.map((x) => (
        <div key={x.name} className="kept">
          <button className="erow" onClick={() => void openLink(x.link)}><span className="erow__name">{x.name}</span><span className="erow__years">{x.note}</span></button>
          <button className="kept__drop" onClick={() => toggleSaved(x)} aria-label={`Remove ${x.name}`}>Remove</button>
        </div>
      ))}
    </div>
  );
}

const LAYERS: [LayerId, string][] = [
  ["political", "States and borders"], ["peoples", "Peoples outside any state"], ["labels", "Names on the map"], ["rulers", "Rulers"],
  ["figures", "Other people"], ["events", "Events"], ["cities", "Cities"], ["sites", "Dated sites"],
];

function MorePage() {
  const mem = useMem();
  const age = useAtlas((s) => ageOf(s.year).id);
  const layers = useAtlas((s) => s.layers);
  return (
    <div className="page">
      <h2 className="page__title">More</h2>
      <div className="more__ways">
        <button onClick={() => openSky()}><b>Same Sky</b><span>A new stranger to name every day</span></button>
        <button onClick={() => openPage("far")}><b>How far are you from Newton?</b><span>From your birth year to anyone in history, life by life</span></button>
        <button onClick={startCompare}><b>Compare two years</b><span>Side by side, with a slider</span></button>
        <button onClick={() => openPage("saved")}><b>Yours</b><span>Favourites, and where you have been</span></button>
        <button onClick={() => void share()}><b>Share this view</b><span>A link to what is on your screen</span></button>
      </div>
      <h3 className="page__h">Show on the map</h3>
      {LAYERS.map(([id, label]) => (
        <label key={id} className="tick"><input type="checkbox" checked={layers[id]} onChange={() => toggleLayer(id)} />{label}</label>
      ))}
      <h3 className="page__h">Sound and keys</h3>
      <label className="tick"><input type="checkbox" checked={mem.sound} onChange={() => remember({ sound: !mem.sound })} />Sounds of the time</label>
      {mem.sound && <p className="page__fine">{SOUNDS[age].what}. <a href={SOUNDS[age].link} target="_blank" rel="noopener noreferrer">Recorded by Joseph Sardin</a></p>}
      <label className="tick tick--keys"><input type="checkbox" checked={mem.letters} onChange={() => remember({ letters: !mem.letters })} />One-letter shortcuts</label>
      <h3 className="page__h">About</h3>
      <button className="btn btn--quiet" onClick={() => store.set({ aboutOpen: true })}>Where all this comes from</button>
      <p className="page__fine"><SkyCredit /></p>
    </div>
  );
}
