import type { Feature, MultiPolygon, Polygon } from "geojson";
import { useEffect, useMemo, useState } from "react";
import { follow, MAX_YEAR, MIN_YEAR, select, setYear, store } from "../app/store";
import { arcFor, type Arc } from "../data/arcs";
import { disputedAt } from "../data/disputed";
import { entityOf, inBox } from "../data/entities";
import { rulerOf } from "../data/elsewhere";
import { reignsIn, type Reign } from "../data/reigns";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { goHere } from "../here/go";
import { loadSnapshot, namesOf, outerRings } from "../map/borders";
import { mapController } from "../map/HistoricalMap";
import { showState } from "../map/goTo";
import { isCultureArea } from "../map/kinds";
import { beforeAndAfter, entitiesWithin, type HeldBy } from "../map/pointLookup";
import { ageIn, formatYear, stayText, wasIn } from "../util";
import type { Entity, PolitySelection } from "../types";
import Elsewhere from "./Elsewhere";
import { BaRow, EntityRow, Line, openThere, Section, Wiki } from "./parts";

/** What the source says about this shape. */
interface Fact { wp?: string; src: string; ohm?: number }
interface Got { year: number; reigns: Reign[]; /** the ruler of the power it answered to, when it had none of its own that we know */ above?: Reign; others: Reign[]; alive: { e: Entity; note: string }[]; fact: Fact | null }

const base = (id: string) => id.split("#")[0];

/** Everybody with something to do with this land in this year, and what exactly that is. */
async function peopleOf(p: PolitySelection, year: number): Promise<Got> {
  const snap = nearestSnapshot(await loadManifest(), p.snapshotYear);
  const [{ fc }, all] = await Promise.all([loadSnapshot(snap.file), reignsIn(year).catch((): Reign[] => [])]);
  const names = namesOf(fc, p.name);
  // the shape that was pressed, not every shape under the same overlord
  const inside = <T extends { lng: number; lat: number }>(list: T[]) => entitiesWithin(fc, (x) => names.has(String(x.NAME)), list);
  const once = <T extends { id: string }>(list: T[]) => list.filter((e, i) => list.findIndex((x) => base(x.id) === base(e.id)) === i);
  const reigns = once(all.filter((r) => r.states.some((n) => names.has(n))));
  const over = p.subjectTo && p.subjectTo !== p.name && !reigns.length ? rulerOf(all, namesOf(fc, p.subjectTo)) : undefined;
  const own = new Set(reigns.map((r) => base(r.id)));
  // known to have lived or worked here in this very year, or else only born here
  const people = (await inBox(year, boxOf(fc.features.filter((x) => names.has(x.properties?.NAME))))).filter((e) => e.kind === "figure" && wasIn(e, year));
  const stay = (e: Entity) => e.stays?.filter((s) => s[0] <= year && year <= s[1]);
  const here = inside(people.flatMap((e) => (stay(e) ?? []).filter((s) => s[4] !== undefined).map((s) => ({ e, s, lng: s[4]!, lat: s[5]! }))));
  const alive = new Map(here.map(({ e, s }) => [e.id, { e, note: stayText(s) }]));
  for (const e of inside(people)) {
    if (alive.has(e.id)) continue;
    const s = stay(e)?.[0], where = e.placeRole === "died" ? "died" : "born";
    alive.set(e.id, { e, note: `${where} in ${e.place}${s ? `, ${stayText(s)}` : ""}` });
  }
  const f = fc.features.find((x) => names.has(x.properties?.NAME))?.properties;
  return {
    year, reigns, above: over, alive: [...alive.values()].sort((a, b) => b.e.prominence - a.e.prominence),
    others: once(inside(all)).filter((r) => !own.has(base(r.id)) && r !== over),
    fact: f ? { wp: f.WP, src: String(f.S ?? ""), ohm: f.O } : null,
  };
}

function boxOf(shapes: Feature[]): [number, number, number, number] {
  const box: [number, number, number, number] = [180, 90, -180, -90];
  for (const f of shapes) for (const ring of outerRings(f.geometry as Polygon | MultiPolygon)) for (const [x, y] of ring) {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return box;
}

/** The years a state is on the map, without the breaks between one border and the next. */
function runs(arc: Arc): [number, number][] {
  const out: [number, number][] = [];
  for (const [from, to] of arc.spans) {
    const last = out[out.length - 1];
    if (last && (from <= last[1] + 1 || (last[1] === -1 && from === 1))) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** "On the map from 30 BCE to 394 CE". The same years as the two ends of the chart, because they are the same numbers. */
function shownFor(arc: Arc): string {
  const all = runs(arc), first = all[0][0], last = all[all.length - 1][1];
  const say = ([a, b]: [number, number]) => (b >= MAX_YEAR ? `since ${formatYear(a)}` : a === b ? `in ${formatYear(a)}` : `from ${formatYear(a)} to ${formatYear(b)}`);
  return `On the map ${all.length < 3 ? all.map(say).join(", and ") : `${say([first, last])}, with breaks`}`;
}

export default function StatePage({ p, year }: { p: PolitySelection; year: number }) {
  const [got, setGot] = useState<Got | null>(null);
  useEffect(() => {
    let alive = true;
    void peopleOf(p, year).then((g) => { if (alive) setGot(g); }, () => {});
    return () => { alive = false; };
  }, [p.name, p.group, p.snapshotYear, year]);

  // what held this exact place in the mapped years either side of this one
  const [ba, setBa] = useState<{ before: HeldBy | null; after: HeldBy | null } | null>(null);
  useEffect(() => {
    let alive = true;
    setBa(null);
    beforeAndAfter(p.lng, p.lat, p.snapshotYear)
      .then((r) => { if (alive) setBa(r); })
      .catch(() => { if (alive) setBa({ before: null, after: null }); });
    return () => { alive = false; };
  }, [p.lng, p.lat, p.snapshotYear]);

  const [arc, setArc] = useState<Arc | null>(null), [india, setIndia] = useState(0);
  useEffect(() => {
    let alive = true;
    setArc(null);
    void arcFor(p.name, p.name === p.group).then((a) => { if (alive) setArc(a); });
    void arcFor("Republic of India", false).then((a) => { if (alive) setIndia(a?.spans[a.spans.length - 1][2] ?? 0); });
    return () => { alive = false; };
  }, [p.group, p.name]);

  const over = [...new Set([p.subjectTo, p.partOf])].filter((n): n is string => !!n && n !== p.name);
  const open = (r: Reign) => void entityOf(r.row).then((e) => { if (e) { select({ kind: "entity", entity: e }); mapController.frameEntity(e); } else store.set({ fault: "people" }); });
  const reignRow = (r: Reign) => <Line key={r.id} e={r} name={r.name} note={r.office} end={ageIn(r, year)} onClick={() => open(r)} />;

  return (
    <div className="sheet__body">
      <h2 className="sheet__title">{p.name}</h2>
      <p className="sheet__sub">{arc ? shownFor(arc) : " "}</p>
      {isCultureArea(p.name) && <p className="sheet__sub">A people, not a state</p>}
      {over.map((n) => <p key={n} className="sheet__sub">Part of <button className="linky" onClick={() => void showState(n, year)}>{n}</button></p>)}
      {disputedAt(p.lng, p.lat, p.snapshotYear).map((t) => <p className="sheet__note" key={t}><strong>Disputed.</strong> {t}</p>)}

      {arc && <Held arc={arc} color={p.color} year={year} name={p.name} india={india} />}

      {got && (got.reigns.length > 0 || got.above) && <Section title="In power">{(got.above ? [got.above] : got.reigns.slice(0, 6)).map(reignRow)}</Section>}

      {got && got.alive.length > 0 && <Some title="Alive then" items={got.alive} row={({ e, note }) => <EntityRow key={e.id} e={e} note={note} end={ageIn(e, year)} />} />}

      <Elsewhere at={p} not={p.name} year={year} />

      {got?.fact?.wp && <section className="sheet__section"><Wiki title={got.fact.wp} /></section>}

      {ba && (ba.before || ba.after) && (
        <Section title="This place, before and after">
          <BaRow when="Before" held={ba.before} current={p.group} />
          <BaRow when="Now" held={{ name: p.name, group: p.group, color: p.color, year }} current={p.group} isNow />
          <BaRow when="After" held={ba.after} current={p.group} />
        </Section>
      )}
      <div className="sheet__actions">
        {ba?.after && <button className="btn" onClick={() => void openThere(p.lng, p.lat, ba.after!.year)}>What happened next, in {formatYear(ba.after.year)}</button>}
        <button className="btn btn--quiet" onClick={() => void goHere(p.lng, p.lat)}>Everyone who held this spot</button>
      </div>

      {got && got.others.length > 0 && (
        <Section title="Ruled from this land, over another state">{got.others.slice(0, 6).map(reignRow)}</Section>
      )}
      {got?.fact && <BorderSource src={got.fact.src} ohm={got.fact.ohm} />}
    </div>
  );
}

/** The first few of a list, and the rest when asked for. */
function Some<T>({ title, items, row }: { title: string; items: T[]; row: (x: T) => React.ReactNode }) {
  const [n, setN] = useState(5);
  return (
    <Section title={title}>
      {items.slice(0, n).map(row)}
      {items.length > n && <button className="page__more" onClick={() => setN(n + 20)}>Show more of {items.length.toLocaleString("en-US")}</button>}
    </Section>
  );
}

const km = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : n >= 1e4 ? (Math.round(n / 1000) * 1000).toLocaleString("en-US") : Math.round(n).toLocaleString("en-US"));
function besideIndia(n: number, india: number): string {
  const x = n / india;
  return !india || x < 0.08 ? "" : x > 1.15 ? `, ${x.toFixed(1)} times India today` : x > 0.85 ? ", about as large as India today" : `, ${Math.round(x * 100)}% of India today`;
}

/** Land held over time, in the source's own square kilometres. The strip is one target: press a year to go there. */
function Held({ arc, color, year, name, india }: { arc: Arc; color: string; year: number; name: string; india: number }) {
  const [over, setOver] = useState<number | null>(null);
  const s = arc.spans, first = Math.max(s[0][0], MIN_YEAR), last = s[s.length - 1][1];
  const now = s.find((q) => q[0] <= year && year <= q[1]), top = Math.max(...s.map((q) => q[2])), W = 100, H = 40;
  const x = (y: number) => ((y - first) / (last - first || 1)) * W, h = (n: number) => (n / top) * (H - 3);
  // one step for each border the source draws, and nothing where there is a break
  const line = useMemo(() => {
    let d = "", end = NaN;
    for (const [a, b, n] of s) {
      const y = (H - h(n)).toFixed(2), from = x(Math.max(a, first)).toFixed(2);
      d += a <= end + 1 || (end === -1 && a === 1) ? `L${from} ${y}` : `${d ? `V${H}` : ""}M${from} ${H}V${y}`;
      d += `H${x(b).toFixed(2)}`;
      end = b;
    }
    return `${d}V${H}`;
  }, [arc]);
  const at = (ev: React.PointerEvent | React.MouseEvent) => {
    const r = ev.currentTarget.getBoundingClientRect();
    return Math.round(first + Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * (last - first)) || 1;
  };
  return (
    <Section title={`Land it held, ${formatYear(year)}`}>
      {now && <p className="sheet__sub">About {km(now[2])} km²{besideIndia(now[2], india)}</p>}
      {last > first && (
        <>
          <div className="arc" role="img" aria-label={`Land held by ${name}, ${formatYear(first)} to ${formatYear(last)}`}
            onPointerMove={(ev) => setOver(at(ev))} onPointerLeave={() => setOver(null)} onClick={(ev) => setYear(at(ev))}>
            <div className="arc__box">
              <svg className="arc__plot" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
                <path d={line} fill={color} fillOpacity={0.4} stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                {over !== null && <line className="arc__pick" x1={x(over)} x2={x(over)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />}
              </svg>
              {now && <i className="arc__now" style={{ left: `${x(year)}%`, bottom: `${(h(now[2]) / H) * 100}%` }} />}
            </div>
            {over !== null && <span className="arc__read tnum" style={{ left: `${Math.min(92, Math.max(8, x(over)))}%` }}>{formatYear(over)}</span>}
            <div className="arc__axis tnum"><span>{formatYear(first)}</span><span>{formatYear(last)}</span></div>
          </div>
          <button className="page__more" onClick={() => { follow(name, first, last); setYear(first); store.set({ playing: true, page: null, story: null }); }}>Watch it change</button>
        </>
      )}
    </Section>
  );
}

/** Which record this state's borders came from, with a link to it. */
function BorderSource({ src, ohm }: { src: string; ohm?: number }) {
  const from = [
    src.includes("s") && <a key="s" href="https://icr.ethz.ch/data/cshapes/" target="_blank" rel="noopener noreferrer">CShapes 2.0</a>,
    src.includes("o") && <a key="o" href={ohm ? `https://www.openhistoricalmap.org/relation/${ohm}` : "https://www.openhistoricalmap.org"} target="_blank" rel="noopener noreferrer">OpenHistoricalMap</a>,
    src.includes("c") && <a key="c" href="https://doi.org/10.1038/s41597-025-04516-9" target="_blank" rel="noopener noreferrer">Cliopatria</a>,
  ].filter(Boolean);
  return <p className="sheet__fine">Borders: {from.map((l, i) => <span key={i}>{i > 0 && " and "}{l}</span>)}. Where two colours melt into each other, the border is only roughly known.</p>;
}
