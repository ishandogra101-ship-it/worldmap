import { useEffect, useMemo, useState } from "react";
import { store, useAtlas, select, setYear, follow } from "../app/store";
import { Icon, eventIcon, figureIcon } from "../design/icons";
import { mapController } from "../map/HistoricalMap";
import { portrait } from "../data/faces";
import { aliveIn, formatYear, lifeText, midYear, roughDistance, seenFrom, spanText, spanYears } from "../util";
import type { Entity, PeopleInfo, PlaceSelection, PolitySelection, PolitySummary, Selection, SiteInfo } from "../types";
import { regionOf, type Region } from "../data/regions";
import { beforeAndAfter, entitiesWithin, polityAt, type HeldBy } from "../map/pointLookup";
import { loadSnapshot } from "../map/borders";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { stateHolding } from "../map/pick";
import { arcFor, type Arc } from "../data/arcs";
import Sheet from "./Sheet";
import Picture from "./Picture";
import { nextAfter, worth } from "./next";
import Neighbour from "../sky/Neighbour";
import { mayPicture, useLead } from "../data/picture";
import { goHere } from "../here/go";
import { isCultureArea, peopleKind } from "../map/kinds";
import { disputedAt } from "../data/disputed";

/**
 * Match a realm against the realm named on a person's record.
 *
 * Substring matching is not safe here: "Holy Roman Empire" contains "Roman
 * Empire", which cheerfully filed Julius Caesar under the HRE. So compare the
 * place words for equality, and treat the polity *type* separately — a realm and
 * a person may disagree about "Kingdom of England" vs "England", but the Roman
 * Republic and the Roman Empire are not the same thing.
 */
const TYPE_WORDS = new Set([
  "empire", "kingdom", "dynasty", "sultanate", "caliphate", "republic", "crown",
  "state", "states", "realm", "khanate", "shogunate", "confederation", "duchy",
  "principality", "federation", "union",
]);
const FILLER = new Set(["the", "of", "and"]);

function split(s: string): { core: Set<string>; type: Set<string> } {
  const core = new Set<string>();
  const type = new Set<string>();
  for (const w of s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ")) {
    if (!w || FILLER.has(w)) continue;
    if (TYPE_WORDS.has(w)) type.add(w);
    else core.add(w);
  }
  return { core, type };
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const w of a) if (!b.has(w)) return false;
  return true;
}

function related(a: string, b: string): boolean {
  const x = split(a), y = split(b);
  if (x.core.size === 0 || y.core.size === 0) return false;
  if (!sameSet(x.core, y.core)) return false;
  // same place; now make sure they do not name conflicting kinds of polity
  if (x.type.size === 0 || y.type.size === 0) return true;
  for (const t of x.type) if (y.type.has(t)) return true;
  return false;
}

/**
 * What else was going on, at this same moment, somewhere else. One entry per
 * region so a single busy corner of the world cannot fill the list.
 */
function elsewhereAt(
  entities: Entity[],
  year: number,
  home: Region,
  limit = 5,
): Array<{ region: Region; e: Entity }> {
  const best = new Map<Region, Entity>();
  for (const e of entities) {
    if (e.kind === "city" || e.wide) continue;
    if (seenFrom(e) > year || year > e.endYear) continue;
    const r = regionOf(e.lng, e.lat);
    if (r === home || r === "Elsewhere") continue;
    const cur = best.get(r);
    if (!cur || e.prominence > cur.prominence) best.set(r, e);
  }
  return [...best.entries()]
    .map(([region, e]) => ({ region, e }))
    .sort((a, b) => b.e.prominence - a.e.prominence)
    .slice(0, limit);
}

/** One major realm per region, away from the region in focus. */
function realmsElsewhere(
  polities: PolitySummary[],
  home: Region,
  self: string,
  limit = 4,
): Array<{ region: Region; p: PolitySummary }> {
  const best = new Map<Region, PolitySummary>();
  for (const p of polities) {
    if (p.tier === 2 || p.group === self) continue;
    const r = regionOf(p.lng, p.lat);
    if (r === home || r === "Elsewhere") continue;
    const cur = best.get(r);
    // A realm with no mapped homeland is anchored on its largest holding, so it
    // lands in that holding's region: in 1900 the group "United Kingdom" sits on
    // British India. It still belongs here — the United Kingdom is what held
    // South Asia that year — but a realm actually seated in the region wins.
    const better = !cur
      || (p.hasHome !== cur.hasHome ? p.hasHome : p.area > cur.area);
    if (better) best.set(r, p);
  }
  return [...best.entries()]
    .map(([region, p]) => ({ region, p }))
    .sort((a, b) => b.p.area - a.p.area)
    .slice(0, limit);
}

/** Opens a person or an event, and goes to where and when it was. */
function goTo(e: Entity): void {
  setYear(e.kind === "event" ? e.startYear : e.kind === "ruler" ? seenFrom(e) : midYear(e));
  select({ kind: "entity", entity: e });
  mapController.frameEntity(e);
}

/** Plays the years of one life, with the panel out of the way and the globe where it began. */
function playLife(e: Entity): void {
  follow(e.name, seenFrom(e), e.endYear, e);
  setYear(seenFrom(e));
  store.set({ playing: true, selection: null, page: null, story: null });
  if (!e.wide) mapController.flyTo(e.lng, e.lat, 3.6);
}

const KIND_LABEL: Record<Entity["kind"], string> = {
  ruler: "Ruler",
  figure: "Person",
  event: "Event",
  city: "City",
};

export default function EntityPanel() {
  const selection = useAtlas((s) => s.selection);
  const entities = useAtlas((s) => s.entities);
  const polities = useAtlas((s) => s.polities);
  // in Compare, a state pressed on the right belongs to the other year
  const year = useAtlas((s) => {
    const c = s.selection, other = s.compareYear;
    if (other === null || c?.kind !== "polity") return s.year;
    return Math.abs(c.snapshotYear - other) < Math.abs(c.snapshotYear - s.year) ? other : s.year;
  });

  const told = useAtlas((s) => s.story !== null);
  // a story lights up its state on the map, and does its own talking
  if (!selection || (told && selection.kind === "polity")) return null;
  const id = selection.kind === "entity" ? selection.entity.id : selection.kind === "polity" ? selection.group + selection.name : selection.kind;
  const keep = selection.kind === "entity" ? { name: selection.entity.name, note: spanText(selection.entity) }
    : selection.kind === "polity" ? { name: `${selection.name}, ${formatYear(year)}`, note: "" }
    : selection.kind === "place" ? { name: selection.name, note: selection.region } : undefined;
  return (
    <Sheet id={id} label="Details" onClose={() => select(null)} keep={keep}>
      {selection.kind === "polity"
        ? <PolityView p={selection} entities={entities} polities={polities} year={year} />
        : selection.kind === "people" ? <PeopleView p={selection.people} others={selection.others} />
        : selection.kind === "site" ? <SiteView s={selection.site} />
        : selection.kind === "blank" ? <BlankView b={selection} />
        : selection.kind === "place" ? <PlaceView p={selection} year={year} />
        : <EntityView e={selection.entity} entities={entities} polities={polities} />}
    </Sheet>
  );
}

const BASEMAPS = "https://github.com/aourednik/historical-basemaps";

function PeopleView({ p, others }: { p: PeopleInfo; others: PeopleInfo[] }) {
  const maps = p.maps?.split(",").map((y) => formatYear(Number(y))) ?? [];
  return (
    <div className="sheet__body">
      <div className="sheet__head">
        <span className="sheet__swatch" style={{ background: p.color }} />
        <div>
          <div className="eyebrow">{peopleKind(p)}</div>
          <h2 className="sheet__title">{p.name}</h2>
          {p.english && !p.name.toLowerCase().includes(p.english.toLowerCase()) && <div className="sheet__sub">{p.english}</div>}
        </div>
      </div>
      <div className="sheet__dates">
        <span className="eyebrow">Shown</span>
        <span className="tnum">{spanYears(p.from, p.to)}</span>
      </div>
      <p className="sheet__fine">
        {p.undated
          ? "The source lists this homeland without a date. We show it from 1492, and not before. They may have formed later, or lived elsewhere at that time."
          : p.maps
          ? `The source draws this on its ${maps.length === 1 ? "map" : "maps"} for ${maps.join(", ")}. It does not say when they arrived or left.`
          : "The source gives these years."}{" "}
        The outline is approximate, so its edge is faded.
      </p>
      {p.kind === "broad" && (
        <p className="sheet__prose">This is a wide label, not the name of one nation. Many different peoples lived here.</p>
      )}
      {!p.qid && p.kind !== "broad" && (
        <p className="sheet__fine">We could not check this name against a second source.</p>
      )}
      <Wiki title={p.wp} />
      {others.length > 0 && (
        <Section title="Also drawn here">
          {others.map((o) => (
            <button key={o.name + o.from} className="sheet__row" onClick={() => select({ kind: "people", people: o, others: [p, ...others.filter((x) => x !== o)] })}>
              <span className="sheet__rowValue">{o.name}</span>
              <span className="sheet__rowLabel">{o.english ?? ""}</span>
            </button>
          ))}
        </Section>
      )}
      <div className="sheet__foot">
        {p.ohm
          ? <Out href={`https://www.openhistoricalmap.org/relation/${p.ohm}`}>OpenHistoricalMap</Out>
          : <Out href={`${BASEMAPS}/blob/2bc211ee968eef5706857a171e68c199ae47c80f/geojson/world_${fileYear(p.maps)}.geojson`}>Source: historical-basemaps</Out>}
        {p.qid && <Out href={`https://www.wikidata.org/wiki/${p.qid}`}>Wikidata</Out>}
      </div>
    </div>
  );
}

function fileYear(maps = ""): string {
  const y = Number(maps.split(",")[0]);
  return y < 0 ? `bc${-y}` : String(y);
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="sheet__link">{children} <Icon name="arrow" size={13} /></a>;
}

function SiteView({ s }: { s: SiteInfo }) {
  return (
    <div className="sheet__body">
      <div className="eyebrow">Dated by radiocarbon</div>
      <h2 className="sheet__title">{s.blurred || !s.name ? (s.sites > 1 ? `${s.sites} sites` : "A dated site") : s.name}</h2>
      <div className="sheet__sub">{s.country}</div>
      <div className="sheet__dates">
        <span className="eyebrow">In use some time in</span>
        <span className="tnum">{spanYears(s.from, s.to)}</span>
      </div>
      <p className="sheet__prose">
        {s.samples === 1 ? "One sample from here was dated." : `${s.samples} samples from here were dated.`}{" "}
        {s.samples === 1
          ? "There is a 95% chance that its true year is in this range."
          : "Each has a 95% chance that its true year is in its own range. This is all their ranges joined together."}
      </p>
      {s.blurred && (
        <p className="sheet__prose">
          The place is approximate. The source hides the exact spot on purpose and gives the middle of the county or province instead.
        </p>
      )}
      <div className="sheet__foot">
        <Out href="https://github.com/people3k/p3k14c">Source: p3k14c</Out>
        {s.lab && <span className="sheet__fine">Sample {s.lab}{s.samples > 1 ? " and others" : ""}</span>}
      </div>
    </div>
  );
}

function BlankView({ b }: { b: Extract<Selection, { kind: "blank" }> }) {
  return (
    <div className="sheet__body">
      <div className="eyebrow">Blank in {formatYear(b.year)}</div>
      <h2 className="sheet__title">
        {b.why === "not-yet" ? "No one known to live here yet" : "No source for this place"}
      </h2>
      {b.why === "not-yet" && (
        <p className="sheet__prose">
          The first sign of people on this island in any of our sources is from {formatYear(b.first!)}: {b.what}. Someone may
          have come earlier without our sources knowing.
        </p>
      )}
      {b.why === "antarctica" && (
        <p className="sheet__prose">None of our sources records a people or a state living in Antarctica.</p>
      )}
      {b.why === "no-source" && (
        <p className="sheet__prose">
          None of our sources says who lived here in this year. That does not mean it was empty.
          {b.near && ` The nearest site dated to this time is ${b.near.name}, about ${b.near.km} km away.`}
        </p>
      )}
    </div>
  );
}

/** A present-day town: who held that ground in the year on screen, and just before and after. */
function PlaceView({ p, year }: { p: PlaceSelection; year: number }) {
  const [got, setGot] = useState<{ year: number; now: HeldBy | null; before: HeldBy | null; after: HeldBy | null } | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const snap = nearestSnapshot(await loadManifest(), year);
      const [{ fc }, ba] = await Promise.all([loadSnapshot(snap.file), beforeAndAfter(p.lng, p.lat, snap.year)]);
      if (alive) setGot({ year, now: polityAt(fc, p.lng, p.lat), ...ba });
    })().catch(() => {});
    return () => { alive = false; };
  }, [p, year]);
  return (
    <div className="sheet__body">
      <div className="eyebrow">Town today</div>
      <h2 className="sheet__title">{p.name}</h2>
      <div className="sheet__sub">{p.region}</div>
      {disputedAt(p.lng, p.lat, year).map((t) => <p className="sheet__note" key={t}><strong>Disputed.</strong> {t}</p>)}
      {got && (
        <Section title="Who held this ground">
          <div className="ba">
            <BaRow when="Before" held={got.before} current={got.now?.group ?? ""} />
            {got.now
              ? <BaRow when="Now" held={{ ...got.now, year: got.year }} current={got.now.group} isNow />
              : <div className="ba__row is-now"><span className="ba__when">Now</span><span className="ba__none">No state on the map</span><span className="ba__year tnum">{formatYear(got.year)}</span></div>}
            <BaRow when="After" held={got.after} current={got.now?.group ?? ""} />
          </div>
        </Section>
      )}
      <div className="sheet__actions sheet__actions--main">
        <button className="btn" onClick={() => void goHere(p.lng, p.lat, p.name)}>Everyone who held {p.name}</button>
        {got?.now && <button className="btn btn--quiet" onClick={() => void openThere(p.lng, p.lat, year)}>About {got.now.name}</button>}
      </div>
      <div className="sheet__foot">
        <Out href="https://www.geonames.org">Position from GeoNames</Out>
      </div>
    </div>
  );
}

/** The state that holds a spot in a year, opened. */
async function openThere(lng: number, lat: number, year: number): Promise<void> {
  const held = await stateHolding(lng, lat, year);
  setYear(year);
  if (held) select(held);
}

function CityFacts({ e }: { e: Entity }) {
  const both = new Set(e.pops!.map((p) => p[2])).size > 1;
  return (
    <>
      {e.other && <p className="sheet__fine">Other names in the source, without dates: {e.other}.</p>}
      <p className="sheet__fine">
        A city is shown for the years it is on the list. Leaving the list does not mean it was abandoned.
        {e.placeUnsure ? " The source is not sure of the exact place." : ""}
      </p>
      <Section title="People living there, by the source's estimate">
        {e.pops!.map(([y, n, w]) => <Row key={y + w} label={formatYear(y) + (both ? (w === "C" ? ", Chandler" : ", Modelski") : "")} value={n.toLocaleString("en-US")} />)}
      </Section>
      <p className="sheet__fine">
        <a href="https://doi.org/10.1038/sdata.2016.34" target="_blank" rel="noopener noreferrer">Reba, Reitsma and Seto</a>, from the
        lists by {[...new Set(e.pops!.map((p) => p[2]))].map((w) => (w === "C" ? "Chandler" : "Modelski")).join(" and ")}
      </p>
    </>
  );
}

function PolityView({ p, entities, polities, year }: {
  p: PolitySelection; entities: Entity[]; polities: PolitySummary[]; year: number;
}) {
  /**
   * Who belongs to this realm, decided by where they are rather than by what
   * their record calls the place.
   *
   * Name matching found a ruler for 17 of the 636 realms in the 1600 snapshot
   * and a figure for none of them, because an imported figure's category is a
   * field — "art", "science" — where a realm name would go. Testing the place
   * recorded for a person against the territory the realm actually holds finds
   * everyone, and needs the two vocabularies to agree about nothing.
   */
  const [within, setWithin] = useState<Entity[] | null>(null);
  useEffect(() => {
    let alive = true;
    setWithin(null);
    (async () => {
      const manifest = await loadManifest();
      const snap = nearestSnapshot(manifest, p.snapshotYear);
      const { fc } = await loadSnapshot(snap.file);
      const people = entities.filter((e) => e.kind === "ruler" || e.kind === "figure");
      // the shape the reader clicked, not every shape sharing its overlord
      const hit = entitiesWithin(
        fc,
        (props) => String(props.NAME ?? props.name ?? "") === p.name,
        people,
      );
      if (alive) setWithin(hit);
    })().catch(() => { if (alive) setWithin([]); });
    return () => { alive = false; };
  }, [entities, p.name, p.snapshotYear]);

  const here = within ?? [];
  const livingNow = (e: Entity) => seenFrom(e) <= year && year <= e.endYear;

  /**
   * Standing inside a territory is not ruling it, and the panel used to say it
   * was. "Ruling in 1450" on the Chagatai Khanate listed Sejong the Great,
   * both Ming emperors, the Khan of Crimea, a king of Nepal and Vasily II of
   * Moscow — because the dataset marks six khanates subject to the Mongol
   * Empire, the panel took the whole group, and everyone standing in a quarter
   * of Eurasia came back as a ruler of the Chagatai Khanate. Ranking the
   * realm's own rulers first did not help: it ordered a false list.
   *
   * Two lists now, because the data supports two different claims. A ruler
   * whose own Wikidata record names this realm is one the atlas can say ruled
   * it. Everyone else was somewhere inside the outline in that year, which is
   * all geography can establish, and the heading says only that.
   */
  const rulesThis = (e: Entity) => !!e.category && related(p.name, e.category);

  const rulersNow = useMemo(
    () => here.filter((e) => e.kind === "ruler" && livingNow(e) && rulesThis(e))
      .sort((a, b) => b.prominence - a.prominence)
      .slice(0, 8),
    [here, year, p.name],
  );
  const alsoHere = useMemo(
    () => here.filter((e) => e.kind === "ruler" && livingNow(e) && !rulesThis(e))
      .sort((a, b) => b.prominence - a.prominence)
      .slice(0, 6),
    [here, year, p.name],
  );
  const figures = useMemo(
    () => here.filter((e) => e.kind === "figure" && livingNow(e))
      .sort((a, b) => b.prominence - a.prominence)
      .slice(0, 8),
    [here, year, p.name],
  );

  /** What the source says about this shape: how long it lasted, and its article. */
  const [fact, setFact] = useState<{ from: number; to: number; wp?: string; src: string; ohm?: number } | null>(null);
  useEffect(() => {
    let alive = true;
    setFact(null);
    (async () => {
      const { fc } = await loadSnapshot(nearestSnapshot(await loadManifest(), p.snapshotYear).file);
      const f = fc.features.find((x) => x.properties?.NAME === p.name)
        ?? fc.features.find((x) => x.properties?.SUBJECTO === p.group);
      if (alive && f) setFact({ from: f.properties!.FROM, to: f.properties!.TO, wp: f.properties!.WP, src: String(f.properties!.S ?? ""), ohm: f.properties!.O });
    })().catch(() => {});
    return () => { alive = false; };
  }, [p.name, p.group, p.snapshotYear]);
  const disputes = disputedAt(p.lng, p.lat, p.snapshotYear);

  const tierName = isCultureArea(p.name)
    ? "A people, not a state"
    : p.tier === 0 ? "Large state" : p.tier === 1 ? "Medium state" : "Small state";

  // What held this exact place in the mapped years either side of this one.
  const [ba, setBa] = useState<{ before: HeldBy | null; after: HeldBy | null } | null>(null);
  useEffect(() => {
    let alive = true;
    setBa(null);
    beforeAndAfter(p.lng, p.lat, p.snapshotYear)
      .then((r) => { if (alive) setBa(r); })
      .catch(() => { if (alive) setBa({ before: null, after: null }); });
    return () => { alive = false; };
  }, [p.lng, p.lat, p.snapshotYear]);

  // How much of the world this realm held in every snapshot it appears in.
  const [arc, setArc] = useState<Arc | null>(null);
  useEffect(() => {
    let alive = true;
    setArc(null);
    arcFor(p.name === p.group ? p.group : p.name, p.name === p.group).then((a) => { if (alive) setArc(a); }).catch(() => {});
    return () => { alive = false; };
  }, [p.group, p.name]);

  // Someone already named above is not "elsewhere", however their coordinates
  // fall: Suleiman sits in Istanbul, which the region lookup calls Europe.
  const named = useMemo(
    () => new Set([...rulersNow, ...figures].map((e) => e.id)),
    [rulersNow, figures],
  );
  const elsewhere = useMemo(
    () => elsewhereAt(entities, year, regionOf(p.lng, p.lat)).filter((o) => !named.has(o.e.id)),
    [entities, year, p.lng, p.lat, named],
  );

  return (
    <div className="sheet__body">
      <div className="sheet__head">
        <span className="sheet__swatch" style={{ background: p.color }} aria-hidden="true" />
        <div>
          <div className="eyebrow">{tierName}</div>
          <h2 className="sheet__title">{p.name}</h2>
        </div>
      </div>

      <div className="sheet__meta">
        <span>In {formatYear(year)}</span>
      </div>

      {disputes.map((t) => <p className="sheet__note" key={t}><strong>Disputed.</strong> {t}</p>)}

      {(p.subjectTo && p.subjectTo !== p.name) && (
        <Row label="Part of" value={p.subjectTo} />
      )}
      {(p.partOf && p.partOf !== p.name && p.partOf !== p.subjectTo) && (
        <Row label="Part of" value={p.partOf} />
      )}

      {ba && (ba.before || ba.after) && (
        <Section title="This place, before and after">
          <div className="ba">
            <BaRow when="Before" held={ba.before} current={p.group} />
            <BaRow when="Now" held={{ name: p.name, group: p.group, color: p.color, year }} current={p.group} isNow />
            <BaRow when="After" held={ba.after} current={p.group} />
          </div>
        </Section>
      )}

      <div className="sheet__actions sheet__actions--main">
        {ba?.after && <button className="btn btn--next" onClick={() => void openThere(p.lng, p.lat, ba.after!.year)}><small>What happened next</small>{ba.after.group === p.group ? ba.after.name : `${ba.after.name} takes over`}, {formatYear(ba.after.year)}</button>}
        <button className="btn btn--quiet" onClick={() => void goHere(p.lng, p.lat)}>Everyone who held this spot</button>
      </div>

      {arc && <ArcView arc={arc} color={p.color} year={year} name={p.name} />}

      <Wiki title={fact?.wp} />

      {rulersNow.length > 0 && (
        <Section title={`Ruling in ${formatYear(year)}`}>
          {rulersNow.map((r) => <EntityRow key={r.id} e={r} />)}
        </Section>
      )}

      {alsoHere.length > 0 && (
        <Section title={`Also inside this territory in ${formatYear(year)}`}>
          {alsoHere.map((r) => <EntityRow key={r.id} e={r} region={r.category} />)}
          <p className="sheet__fine">
            They ruled from here, but over another state.
          </p>
        </Section>
      )}

      {figures.length > 0 && (
        <Section title={`Born here, alive in ${formatYear(year)}`}>
          {figures.map((f) => <EntityRow key={f.id} e={f} />)}
        </Section>
      )}

      <Elsewhere
        realms={realmsElsewhere(polities, regionOf(p.lng, p.lat), p.group)}
        people={elsewhere}
      />

      {fact && <BorderSource src={fact.src} ohm={fact.ohm} />}
    </div>
  );
}

function EntityView({ e, entities, polities }: {
  e: Entity; entities: Entity[]; polities: PolitySummary[];
}) {
  const kindLabel = KIND_LABEL[e.kind];
  const isPoint = e.kind === "event" && e.startYear === e.endYear;
  const span = spanText(e), lived = lifeText(e);
  const verb =
    e.kind === "ruler" ? "In power"
    : e.kind === "figure" ? (e.ongoing ? "Life" : "Lived")
    : e.kind === "city" ? ("Listed")
    : "When";

  /**
   * Others who held the same realm, in a window around this one.
   *
   * The list was the first six by date, so every Ottoman panel showed Osman I
   * through Murad II and stopped: whoever you opened, you saw the founders and
   * never the succession. Mehmed II's own panel ended at his predecessor and
   * gave no hint that Bayezid II, Selim I or Suleiman followed him.
   *
   * Centring the window on the subject shows who came just before and just
   * after, which is the question a succession list is being asked. Where the
   * subject sits near one end of a dynasty the window slides rather than
   * shrinking, so a founder still gets a full list of successors.
   */
  const peers = useMemo(() => {
    if (!e.category) return [];
    const all = entities
      .filter((o) => o.id !== e.id && o.category && related(e.category!, o.category) && o.kind === "ruler")
      .sort((a, b) => a.startYear - b.startYear);
    if (all.length <= 6) return all;
    const after = all.findIndex((o) => o.startYear > e.startYear);
    const at = after === -1 ? all.length : after;
    const start = Math.min(Math.max(0, at - 3), all.length - 6);
    return all.slice(start, start + 6);
  }, [entities, e]);

  const mid = Math.round((e.startYear + e.endYear) / 2);

  const contemporaries = useMemo(
    () => entities
      .filter((o) => o.id !== e.id && o.kind !== "event" && o.kind !== "city"
        && aliveIn(o, mid))
      .sort((a, b) => worth(b, e) - worth(a, e))
      // somebody who ruled twice has two records, and is still one person
      .filter((o, i, l) => l.findIndex((x) => x.id.split("#")[0] === o.id.split("#")[0]) === i && o.id.split("#")[0] !== e.id.split("#")[0])
      .slice(0, 5),
    [entities, e, mid],
  );

  /**
   * Events inside this life or reign: the best known first, less so the further
   * away. Anything in another part of the world says where it was, so that the
   * list never hints at a link that is not there.
   */
  const during = useMemo(() => {
    if (e.kind === "event" || e.startYear === e.endYear) return [];
    const home = regionOf(e.lng, e.lat);
    return entities
      .filter((o) => o.kind === "event" && o.startYear >= e.startYear && o.startYear <= e.endYear)
      .sort((a, b) => worth(b, e) - worth(a, e))
      .slice(0, 6)
      .map((o) => {
        // The region boundaries are meridians and parallels, so two points a
        // few kilometres apart can fall either side of one: Mehmed sits in
        // Europe and Constantinople in West Asia, across the same strait. A
        // region is only worth printing once the distance is on the scale of a
        // region itself, which 10 degrees is and the Bosphorus is not.
        const r = regionOf(o.lng, o.lat);
        const far = !o.wide && !e.wide && roughDistance(o, e) > 100;
        return { e: o, region: r !== home && far ? r : undefined };
      });
  }, [entities, e]);

  const elsewhere = useMemo(
    () => elsewhereAt(entities, mid, regionOf(e.lng, e.lat)),
    [entities, mid, e.lng, e.lat],
  );

  const whileLabel = e.kind === "ruler"
    ? "Meanwhile"
    : e.kind === "figure" ? "In the same years"
    : "";

  const year = useAtlas((s) => s.year);
  const next = useMemo(() => nextAfter(e, entities, year, related), [e, entities, year]);
  const may = mayPicture(e);
  const l = useLead(e.wp);
  const pic = may ? l?.pic : undefined;
  const name = (
    <div className="hero__name">
      <h2 className="sheet__title">{e.name}</h2>
      <p className="sheet__sub">{e.kind === "event" ? "" : `${kindLabel}${e.category ? `, ${e.category}` : ""}`}</p>
    </div>
  );

  return (
    <div className="sheet__body">
      {pic ? <Picture pic={pic} face={e.kind !== "event"}>{name}</Picture> : (
        <div className="sheet__head">
          {e.portrait && <Portrait file={e.portrait} />}
          {name}
        </div>
      )}

      <div className="sheet__dates">
        <span className="eyebrow">{verb}</span>
        <span className="tnum">{span}</span>
      </div>
      {lived && <div className="sheet__dates"><span className="eyebrow">{e.living ? "Life" : "Lived"}</span><span className="tnum">{lived}</span></div>}

      {l?.text ? (
        <>
          <p className="sheet__prose">{l.text}</p>
          <p className="sheet__fine"><a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(e.wp!.replace(/ /g, "_"))}`} target="_blank" rel="noopener noreferrer">From Wikipedia</a>, CC BY-SA 4.0</p>
        </>
      ) : e.description && <p className="sheet__prose">{e.description}</p>}
      {e.disputed && <p className="sheet__fine">Historians disagree about whether this person lived.</p>}
      {e.kind === "city" && e.pops && <CityFacts e={e} />}

      <div className="sheet__actions sheet__actions--main">
        {next && (
          <button className="btn btn--next" onClick={() => goTo(next)}>
            <small>What happened next</small>{next.name}{next.startYear !== year && `, ${formatYear(next.startYear)}`}
          </button>
        )}
        {!isPoint && e.kind !== "event" && e.kind !== "city" && (
          <button className="btn btn--quiet" onClick={() => playLife(e)}>{e.kind === "ruler" ? "Play this reign" : "Play this life"}</button>
        )}
        <button className="btn btn--quiet" onClick={() => { setYear(isPoint ? e.startYear : midYear(e)); mapController.frameEntity(e); }}>Show on the map</button>
      </div>

      {(e.kind === "ruler" || e.kind === "figure") && <Neighbour e={e} />}

      {e.wide && <p className="sheet__fine">{e.wide === "country" ? "The source names only the country, so this has no mark on the map." : "Spread over too large an area to mark at one spot."}</p>}
      {e.place && (
        <p className="sheet__fine">
          {e.placeRole === "born" ? `Shown at the birthplace, ${e.place}.` : e.placeRole === "died" ? `The sources give no birthplace that can be put on the map. Shown at the place of death, ${e.place}, in the year they died.` : e.placeRole === "seat" ? `Shown at ${e.place}${e.oneOf ? ", one of several capitals its source lists" : ""}.` : `At ${e.place}.`}
        </p>
      )}

      {e.kind !== "city" && peers.length > 0 && (
        <Section title="Others who ruled here">
          {peers.map((p) => <EntityRow key={p.id} e={p} />)}
        </Section>
      )}

      {during.length > 0 && whileLabel && (
        <Section title={whileLabel}>
          {during.map((d) => <EntityRow key={d.e.id} e={d.e} region={d.region} />)}
        </Section>
      )}

      {e.kind !== "city" && contemporaries.length > 0 && (
        <Section title="Alive at the same time">
          {contemporaries.map((c) => <EntityRow key={c.id} e={c} />)}
        </Section>
      )}

      <Elsewhere
        realms={realmsElsewhere(polities, regionOf(e.lng, e.lat), "")}
        people={elsewhere}
      />

      <div className="sheet__foot">
        {e.source && (
          <a href={e.source} target="_blank" rel="noopener noreferrer" className="sheet__link">
            Source <Icon name="arrow" size={13} />
          </a>
        )}
        {e.portraitCredit && <span className="sheet__fine">Portrait: {e.portraitCredit}</span>}
      </div>
    </div>
  );
}

function Portrait({ file }: { file: string }) {
  const { src, style } = portrait(file, 640);
  return <span className="sheet__portrait"><img src={src} alt="" style={style as React.CSSProperties} /></span>;
}

function Elsewhere({
  realms, people,
}: {
  realms: Array<{ region: Region; p: PolitySummary }>;
  people: Array<{ region: Region; e: Entity }>;
}) {
  if (realms.length === 0 && people.length === 0) return null;
  return (
    <Section title="Elsewhere in the world">
      {realms.map(({ region, p }) => (
        <button
          key={p.group}
          className="erow"
          onClick={() => {
            select({
              kind: "polity", name: p.name, group: p.group, color: p.color,
              tier: p.tier, area: p.area, lng: p.lng, lat: p.lat,
              snapshotYear: store.get().snapshotYear ?? store.get().year,
            });
            mapController.framePolity(p);
          }}
        >
          <span className="erow__icon"><span className="erow__swatch" style={{ background: p.color }} /></span>
          <span className="erow__name">{p.name}</span>
          <span className="erow__region">{region}</span>
        </button>
      ))}
      {people.map(({ region, e }) => <EntityRow key={e.id} e={e} region={region} />)}
    </Section>
  );
}

/** Land held over time, in the source's own square kilometres. */
function ArcView({
  arc, color, year, name,
}: { arc: Arc; color: string; year: number; name: string }) {
  const s = arc.spans;
  const first = s[0][0], last = s[s.length - 1][1];
  const peak = s.reduce((m, q) => (q[2] > m[2] ? q : m), s[0]);
  if (last <= first) return null;
  const pts = s.map((q) => [q[0], q[2]] as [number, number]).concat([[last, s[s.length - 1][2]]]);
  const W = 100, H = 40;
  const x = (yr: number) => ((yr - first) / (last - first)) * W;
  const h = (e: number) => Math.sqrt(e / peak[2]) * (H - 3);
  const line = pts.map((q) => `${x(q[0]).toFixed(2)},${(H - h(q[1])).toFixed(2)}`).join(" ");
  const km = peak[2] >= 1e6 ? `${(peak[2] / 1e6).toFixed(1)} million` : (Math.round(peak[2] / 1000) * 1000).toLocaleString("en-US");
  return (
    <Section title="Land held over time">
      <ArcPlot
        pts={pts} color={color} year={year} first={first} last={last}
        W={W} H={H} line={line} area={`${x(first)},${H} ${line} ${x(last)},${H}`} x={x} h={h}
        peak={[peak[0], peak[2]]} inSpan={year >= first && year <= last}
      />
      <p className="sheet__fine">
        On this map from {formatYear(first)} to {formatYear(last)}. Largest around {formatYear(peak[0])},
        at roughly {km} km².
      </p>
      <div className="sheet__actions sheet__actions--tight">
        <button
          className="btn btn--quiet"
          onClick={() => { follow(name, Math.max(first, -3000), last); setYear(first); store.set({ playing: true, page: null, story: null }); }}
        >
          Watch it change
        </button>
      </div>
    </Section>
  );
}

/** The article's own opening, fetched when asked for and credited where it stands. */
function Wiki({ title }: { title?: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setText(null);
    if (!title) return;
    fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.type === "standard") setText(j.extract); })
      .catch(() => {});
    return () => { alive = false; };
  }, [title]);
  if (!title) return null;
  return (
    <div className="wiki">
      {text && <p className="sheet__prose">{text}</p>}
      <p className="sheet__fine">
        <a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`} target="_blank" rel="noopener noreferrer">
          {text ? "From Wikipedia" : "Read on Wikipedia"}
        </a>
        {text ? ", CC BY-SA 4.0" : ""}
      </p>
    </div>
  );
}

/**
 * The plot doubles as a scrubber: the whole strip is one target that snaps to
 * the nearest mapped snapshot, rather than fifteen dots a few pixels wide.
 */
function ArcPlot({
  pts, color, year, first, last, W, H, line, area, x, h, peak, inSpan,
}: {
  pts: Array<[number, number]>; color: string; year: number;
  first: number; last: number; W: number; H: number;
  line: string; area: string;
  x: (y: number) => number; h: (e: number) => number;
  peak: [number, number]; inSpan: boolean;
}) {
  const [hoverYear, setHoverYear] = useState<number | null>(null);

  const nearest = (clientX: number, el: HTMLElement): [number, number] => {
    const r = el.getBoundingClientRect();
    const target = first + ((clientX - r.left) / r.width) * (last - first);
    return pts.reduce((m, q) => (Math.abs(q[0] - target) < Math.abs(m[0] - target) ? q : m), pts[0]);
  };

  const shown = hoverYear !== null ? pts.find((q) => q[0] === hoverYear) : null;

  return (
    <div
      className="arc"
      role="group"
      aria-label={`Extent from ${formatYear(first)} to ${formatYear(last)}`}
      onPointerMove={(ev) => setHoverYear(nearest(ev.clientX, ev.currentTarget)[0])}
      onPointerLeave={() => setHoverYear(null)}
      onClick={(ev) => setYear(nearest(ev.clientX, ev.currentTarget)[0])}
    >
      <svg className="arc__plot" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <polygon points={area} fill={color} opacity={0.26} />
        <polyline points={line} fill="none" stroke={color} strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
        {inSpan && (
          <line className="arc__now" x1={x(year)} x2={x(year)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />
        )}
        {shown && (
          <line className="arc__pick" x1={x(shown[0])} x2={x(shown[0])} y1={0} y2={H} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <span
        className="arc__peak"
        style={{ left: `${x(peak[0])}%`, bottom: `${(h(peak[1]) / H) * 100}%` }}
        aria-hidden="true"
      />
      {shown && (
        <span className="arc__read tnum" style={{ left: `${x(shown[0])}%` }}>
          {formatYear(shown[0])}
        </span>
      )}
      <div className="arc__axis">
        <span className="tnum">{formatYear(first)}</span>
        <span className="tnum">{formatYear(last)}</span>
      </div>
    </div>
  );
}

function BaRow({
  when, held, current, isNow,
}: { when: string; held: HeldBy | null; current: string; isNow?: boolean }) {
  // the map ends at the present, so nothing comes after it
  if (!held && when === "After" && store.get().year >= 2024) return null;
  if (!held) {
    return (
      <div className="ba__row ba__row--none">
        <span className="ba__when">{when}</span>
        <span className="ba__none">Nobody on this map</span>
      </div>
    );
  }
  // Repeating the realm's own name either side of "now" answers nothing. Naming a
  // realm only where power actually changed hands makes the change the thing you see.
  const same = !isNow && held.group === current;
  return (
    <button
      className={`ba__row ${isNow ? "is-now" : ""}`}
      onClick={() => !isNow && setYear(held.year)}
      disabled={isNow}
    >
      <span className="ba__when">{when}</span>
      {same ? (
        <span className="ba__same">Same state</span>
      ) : (
        <>
          <span className="ba__swatch" style={{ background: held.color }} />
          <span className={`ba__name ${isNow ? "" : "is-changed"}`}>{held.name}</span>
        </>
      )}
      <span className="ba__year tnum">{formatYear(held.year)}</span>
    </button>
  );
}

/** Which record this state's borders came from, with a link to it. */
function BorderSource({ src, ohm }: { src: string; ohm?: number }) {
  const from = [
    src.includes("s") && <a key="s" href="https://icr.ethz.ch/data/cshapes/" target="_blank" rel="noopener noreferrer">CShapes 2.0</a>,
    src.includes("o") && <a key="o" href={ohm ? `https://www.openhistoricalmap.org/relation/${ohm}` : "https://www.openhistoricalmap.org"} target="_blank" rel="noopener noreferrer">OpenHistoricalMap</a>,
    src.includes("c") && <a key="c" href="https://doi.org/10.1038/s41597-025-04516-9" target="_blank" rel="noopener noreferrer">Cliopatria</a>,
  ].filter(Boolean) as React.ReactElement[];
  return (
    <p className="sheet__fine">
      Borders: {from.map((l, i) => <span key={i}>{i > 0 && " and "}{l}</span>)}. A sharp line is a documented
      border. A faded edge is approximate.
    </p>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sheet__section">
      <h3 className="eyebrow sheet__sectionTitle">{title}</h3>
      <div className="sheet__rows">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="sheet__row">
      <span className="sheet__rowLabel">{label}</span>
      <span className="sheet__rowValue">{value}</span>
    </div>
  );
}

function EntityRow({ e, muted, region }: { e: Entity; muted?: boolean; region?: string }) {
  const isPoint = e.kind === "event" && e.startYear === e.endYear;
  return (
    <button
      className={`erow ${muted ? "is-muted" : ""}`}
      onClick={() => {
        select({ kind: "entity", entity: e });
        const mid = isPoint ? e.startYear : midYear(e);
        setYear(mid);
        if (store.get().zoom < 3) mapController.frameEntity(e);
      }}
    >
      <span className="erow__icon">
        <Icon
          name={e.kind === "ruler" ? "ruler" : e.kind === "event" ? eventIcon(e.category) : figureIcon(e.category)}
          size={14}
        />
      </span>
      <span className="erow__name">{e.name}</span>
      {region && <span className="erow__region">{region}</span>}
      <span className="erow__years tnum">
        {spanText(e)}
      </span>
    </button>
  );
}
