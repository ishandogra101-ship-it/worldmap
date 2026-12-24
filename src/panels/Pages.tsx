import { useEffect, useMemo, useState } from "react";
import { openPage, select, setYear, startStory, store, toggleLayer, useAtlas } from "../app/store";
import { loadCover, peopleIn, type Cover } from "../data/entities";
import { STORIES } from "../data/stories";
import { mapController } from "../map/HistoricalMap";
import { formatYear, seenFrom, spanText } from "../util";
import type { Entity, LayerId, PolitySummary } from "../types";
import { SkyCredit } from "../hud/Sky";
import Sheet from "./Sheet";

export default function Pages() {
  const page = useAtlas((s) => s.page);
  if (!page) return null;
  const close = () => openPage(null);
  if (page === "year") return <Sheet id="year" label="Everything in this year" onClose={close}><YearPage /></Sheet>;
  if (page === "stories") return <Sheet id="stories" label="Stories" onClose={close}><StoriesPage /></Sheet>;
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
    const alive = entities.filter((e) => seenFrom(e) <= year && year <= e.endYear);
    return {
      rulers: best(alive.filter((e) => e.kind === "ruler")),
      people: best(alive.filter((e) => e.kind === "figure")),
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
      <List title="Alive" items={people} row={(e) => <PersonRow key={e.id} e={e} />} />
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

function PersonRow({ e }: { e: Entity }) {
  return <button className="erow" onClick={() => openEntity(e)}><span className="erow__name">{e.name}</span><span className="erow__years">{spanText(e)}</span></button>;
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
  return (
    <div className="page">
      <h2 className="page__title">Stories</h2>
      {STORIES.map((s) => (
        <button key={s.id} className="tale-row" onClick={() => startStory(s.id)}><b>{s.title}</b><span>{s.blurb}</span></button>
      ))}
    </div>
  );
}

const LAYERS: [LayerId, string][] = [
  ["political", "States and borders"], ["peoples", "Peoples outside any state"], ["labels", "Names on the map"], ["rulers", "Rulers"],
  ["figures", "Other people"], ["events", "Events"], ["cities", "Cities"], ["sites", "Dated sites"],
];

function MorePage() {
  const layers = useAtlas((s) => s.layers);
  return (
    <div className="page">
      <h2 className="page__title">More</h2>
      <h3 className="page__h">Show on the map</h3>
      {LAYERS.map(([id, label]) => (
        <label key={id} className="tick"><input type="checkbox" checked={layers[id]} onChange={() => toggleLayer(id)} />{label}</label>
      ))}
      <h3 className="page__h">About</h3>
      <button className="btn btn--quiet" onClick={() => store.set({ aboutOpen: true })}>Where all this comes from</button>
      <p className="page__fine"><SkyCredit /></p>
    </div>
  );
}
