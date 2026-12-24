import { useEffect, useMemo, useState } from "react";
import { store, useAtlas, select, setYear, follow } from "../app/store";
import { Icon } from "../design/icons";
import { mapController } from "../map/HistoricalMap";
import { portrait } from "../data/faces";
import { aliveIn, formatYear, lifeText, placeIn, roughDistance, seenFrom, spanText, spanYears } from "../util";
import type { Entity, PeopleInfo, PlaceSelection, Selection, SiteInfo } from "../types";
import { regionOf } from "../data/regions";
import { beforeAndAfter, polityAt, type HeldBy } from "../map/pointLookup";
import { loadSnapshot } from "../map/borders";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { peopleKind } from "../map/kinds";
import { mayPicture, useLead } from "../data/picture";
import { disputedAt } from "../data/disputed";
import { goHere } from "../here/go";
import Neighbour from "../sky/Neighbour";
import Elsewhere from "./Elsewhere";
import Picture from "./Picture";
import Sheet from "./Sheet";
import StatePage from "./StatePage";
import { nextAfter, worth } from "./next";
import { BaRow, EntityRow, goTo, openThere, Out, Row, Section, stay, Wiki } from "./parts";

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
        ? <StatePage p={selection} entities={entities} year={year} />
        : selection.kind === "people" ? <PeopleView p={selection.people} others={selection.others} />
        : selection.kind === "site" ? <SiteView s={selection.site} />
        : selection.kind === "blank" ? <BlankView b={selection} />
        : selection.kind === "place" ? <PlaceView p={selection} year={year} />
        : <EntityView e={selection.entity} entities={entities} />}
      {selection.kind !== "polity" && <Elsewhere at={selection.kind === "entity" ? selection.entity : selection.kind === "people" ? selection.people : selection.kind === "site" ? selection.site : selection} year={year} />}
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

function EntityView({ e, entities }: { e: Entity; entities: Entity[] }) {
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

      <Wiki title={e.wp} instead={e.description} />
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
        <button className="btn btn--quiet" onClick={() => { setYear(stay(e)); mapController.frameEntity(e); }}>Show on the map</button>
      </div>

      {(e.kind === "ruler" || e.kind === "figure") && <Neighbour e={e} />}

      {e.wide && <p className="sheet__fine">{e.wide === "country" ? "The source names only the country, so this has no mark on the map." : "Spread over too large an area to mark at one spot."}</p>}
      {e.stays && <Section title="Where they were">{e.stays.map((s) => <Row key={s[0] + s[2] + s[3]} label={spanYears(s[0], s[1])} value={`${s[3] === "lived" ? "Lived" : "Worked"} in ${s[2]}`} />)}</Section>}
      {e.place && (
        <p className="sheet__fine">
          {placeIn(e, year).stay ? `Shown at ${placeIn(e, year).stay![2]} in this year, and at the birthplace when nothing says where they were.` : e.placeRole === "born" ? `Shown at the birthplace, ${e.place}.` : e.placeRole === "died" ? `The sources give no birthplace that can be put on the map. Shown at the place of death, ${e.place}, in the year they died.` : e.placeRole === "seat" ? `Shown at ${e.place}${e.oneOf ? ", one of several capitals its source lists" : ""}.` : `At ${e.place}.`}
        </p>
      )}

      {e.kind !== "city" && peers.length > 0 && (
        <Section title="Others who ruled here">
          {peers.map((p) => <EntityRow key={p.id} e={p} />)}
        </Section>
      )}

      {during.length > 0 && whileLabel && (
        <Section title={whileLabel}>
          {during.map((d) => <EntityRow key={d.e.id} e={d.e} note={d.region} />)}
        </Section>
      )}

      {e.kind !== "city" && contemporaries.length > 0 && (
        <Section title="Alive at the same time">
          {contemporaries.map((c) => <EntityRow key={c.id} e={c} />)}
        </Section>
      )}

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
