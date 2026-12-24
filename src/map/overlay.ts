import type maplibregl from "maplibre-gl";
import type { Entity, LayerId, PeopleInfo, PolitySummary } from "../types";
import { iconSvg, figureIcon } from "../design/icons";
import { formatYearShort, placeIn, seenFrom, spanText, wasIn } from "../util";
import { portrait } from "../data/faces";
import { isCultureArea, peopleKind } from "./kinds";
import { peoplesUnder, shortName } from "./ground";
import { face, facing, onGlobe } from "./frame";
import { SEAS } from "./seas";
import { statesOf, stateUnder } from "./world";

/** What lasted for centuries: its label carries no year, which would read as if it were a single event. */
const LASTING = new Set(["ancient city", "lost city", "culture"]);

/**
 * Everything drawn *above* the map canvas: the names of states and seas, and
 * close in the people, events and cities.
 *
 * All of it lives in one absolutely-positioned overlay that we project and
 * place ourselves, rather than one MapLibre Marker per item. That buys three
 * things that matter at scale: real collision detection between labels, a
 * single priority ordering across every overlay type, and DOM nodes we can
 * recycle instead of rebuilding each frame.
 */

type Kind = "label" | "ruler" | "figure" | "event" | "city";

interface Candidate {
  key: string;
  kind: Kind;
  lng: number;
  lat: number;
  weight: number;      // higher wins a collision
  w: number;           // estimated on-screen box, px
  h: number;
  entity?: Entity;
  polity?: PolitySummary;
  tier?: 0 | 1 | 2;
  /** a label as it is written, with its line break */
  text?: string;
  subject?: { name: string; group: string; color: string };
  people?: PeopleInfo;
}

/** x, y is the point on the ground; ox, oy is where the box around it is centred. */
interface Placed extends Candidate { x: number; y: number; ox: number; oy: number }

/** The name as written on the map: what happened once carries its year. */
function nameOf(e: Entity): string {
  return e.kind === "event" && !LASTING.has(e.category ?? "") && !e.name.includes(String(Math.abs(e.startYear)))
    ? `${e.name}, ${formatYearShort(e.startYear)}` : e.name;
}
const small = () => window.innerWidth <= 760;
/** Names longer than this take a second line; .ov-marker__name in index.css has the same width. */
const nameWidth = () => (small() ? 124 : 150);

/** The letters of index.css, so that the room kept for a name is the room it takes: weight, size, size on a phone, space between letters, height of a line. */
const LETTERS = {
  t0: [600, 18, 15.5, 0.08, 20], t1: [600, 15, 13.5, 0.045, 17], t2: [500, 13.5, 12.5, 0.025, 15],
  sub: [500, 13, 12, 0.025, 15], people: [400, 13.5, 12.5, 0.02, 15],
  name: [500, 13, 12, 0, 15], pin: [600, 15, 15, 0, 18],
} as const;
type Letters = keyof typeof LETTERS;
const pen = document.createElement("canvas").getContext("2d");
const widths = new Map<string, number>();
document.fonts?.addEventListener?.("loadingdone", () => widths.clear());
function wide(text: string, l: Letters): number {
  const [weight, big, little, apart] = LETTERS[l], size = small() ? little : big, key = `${l}${size}${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    if (pen) pen.font = `${weight} ${size}px Geist, system-ui, sans-serif`;
    w = (pen ? pen.measureText(text).width : text.length * 8) + text.length * size * apart;
    widths.set(key, w);
  }
  return w;
}
/** A long name goes on two lines, split at the space nearest its middle. */
function lines(text: string, l: Letters): { text: string; w: number; h: number } {
  const w = wide(text, l), one = LETTERS[l][4];
  if (w < 130 || !text.includes(" ")) return { text, w: w + 12, h: one + 4 };
  let at = -1;
  for (let i = text.indexOf(" "); i > 0; i = text.indexOf(" ", i + 1)) if (at < 0 || Math.abs(i - text.length / 2) < Math.abs(at - text.length / 2)) at = i;
  const a = text.slice(0, at), b = text.slice(at + 1);
  return { text: `${a}\n${b}`, w: Math.max(wide(a, l), wide(b, l)) + 12, h: one * 2 + 4 };
}

/** A face or a crown gets a big mark; somebody with no picture gets a plain dot beside the name. */
const faceless = (e: Entity) => e.kind === "figure" && !e.portrait;
const markSize = (e: Entity) => (e.kind === "event" ? 12 : e.kind === "city" ? 8 : faceless(e) ? 10 : 28 + (e.prominence / 100) * 20) * (small() ? 0.88 : 1);

/** The flat map ends at 85 degrees. The South Pole is shown at its edge. */
export const onMap = (lat: number) => Math.max(-85, Math.min(85, lat));

/** What lies on top of the map. A label half under one of these reads as cut off. */
const COVERS = ".dial, .games > *, .search, .looks, .zoom, .year--sky, .sheet, .meet__end, .meet > figure, .story";
interface Box { l: number; t: number; r: number; b: number }

export interface OverlayCallbacks {
  onSelectEntity: (e: Entity) => void;
  onSelectPolity: (p: PolitySummary) => void;
  onSelectPeople: (p: PeopleInfo) => void;
  onHover: (info: { name: string; subtitle?: string; detail?: string; color?: string; x: number; y: number } | null) => void;
}

/**
 * What comes in at which zoom: from afar only the names of states and seas,
 * then the cities, and closer still the people and events of the year.
 *
 * Each kind takes its best-documented first, so a thin century shows its thin
 * best instead of nothing. Being well documented decides who is drawn first when
 * space runs out. It never says who mattered.
 */
const inSteps = (zoom: number, ...steps: [upTo: number, many: number][]) => steps.find(([z]) => zoom < z)?.[1] ?? MAX_MARKERS;
const peopleBudget = (zoom: number) => inSteps(zoom, [4, 0], [4.6, 8], [5.6, 18], [6.6, 32], [9.1, 60]);
const eventBudget = (zoom: number) => inSteps(zoom, [4.6, 0], [5.6, 6], [6.6, 14], [9.1, 40]);
const cityBudget = (zoom: number) => inSteps(zoom, [3.4, 0], [3.9, 8], [4.6, 14], [5.6, 18], [6.6, 26], [9.1, 60]);
const labelBudget = (zoom: number) => inSteps(zoom, [2, 6], [2.7, 9], [3.2, 15], [3.8, 26], [9.1, MAX_LABELS]);
/** Someone without a picture is only a dot and a name, and waits until there is room to read it. */
const FACES_ONLY = 5;
/** From this far out only the big states are named, each on its own land. */
const FAR = 2.4;

/** The share of the screen a state must hold before it is named. */
const labelMinArea = (zoom: number) => (zoom < 3.4 ? 8_000 : 2_200);

/** Nearer the edge of the globe than this, nothing is marked. */
const RIM = 0.36;
/** A name runs on beside its place, so it has to stand further in than a face. */
const leastFace = (kind: Kind | "label") => (kind === "label" ? 0.55 : kind === "city" ? 0.62 : RIM);
/** How long a mark takes to fade away, in milliseconds. The same as in index.css. */
const GONE = 350;
const MAX_MARKERS = 130;
const MAX_LABELS = 60;
const EVENT_WINDOW = 2; // years either side; the label always carries the real year

/**
 * Buckets each entity into every decade its marker could appear in.
 *
 * An event is catchable for EVENT_WINDOW years either side of its date, so its
 * bucket range is widened to match — otherwise scrubbing past a decade boundary
 * would blink it out a few years early.
 */
function indexByDecade(entities: Entity[]): Map<number, Entity[]> {
  const out = new Map<number, Entity[]>();
  for (const e of entities) {
    if (e.wide) continue;
    const pad = e.kind === "event" && e.startYear === e.endYear ? EVENT_WINDOW : 0;
    const from = Math.floor((seenFrom(e) - pad) / 10);
    const to = Math.floor((e.endYear + pad) / 10);
    // a record with a nonsense span would otherwise be inserted into thousands
    // of buckets; the importer drops those, and this is the second line
    if (to - from > 40 && e.kind !== "city" && e.kind !== "event") continue;
    for (let d = from; d <= to; d++) {
      const bucket = out.get(d);
      if (bucket) bucket.push(e);
      else out.set(d, [e]);
    }
  }
  return out;
}

function activeAt(e: Entity, year: number): boolean {
  if (e.kind === "event" && e.startYear === e.endYear) {
    return Math.abs(year - e.startYear) <= EVENT_WINDOW;
  }
  return wasIn(e, year);
}

export class OverlayEngine {
  private map: maplibregl.Map;
  private cb: OverlayCallbacks;
  private root: HTMLDivElement;
  /** what is on the map; `out` is set while it fades away */
  private nodes = new Map<string, { el: HTMLElement; item: Placed; out: number }>();
  private candidates: Candidate[] = [];
  /**
   * Entities bucketed by decade of their active span.
   *
   * rebuild() runs on every year change, and scrubbing changes the year every
   * frame. Walking the whole list was fine for fifty curated records and is not
   * fine for the tens of thousands the Wikidata import brings. Bucketing turns
   * that per-frame scan into a lookup plus a few hundred candidates.
   */
  private byDecade = new Map<number, Entity[]>();
  private polityByGroup = new Map<string, PolitySummary>();
  /** sovereign realms visible on screen, anchored inside the viewport */
  private visibleSov: Array<{ p: PolitySummary; lng: number; lat: number; cells: number; tier: 0 | 1 | 2 }> = [];
  /** territories whose own name differs from their sovereign: vassals, subject
   *  states, hordes. The source data carries these and they are most of what
   *  makes a zoomed-in view worth reading. */
  private visibleSub: Array<{ name: string; group: string; color: string; lng: number; lat: number; cells: number }> = [];
  /** homelands on screen where no state is drawn over them */
  private visiblePeople: Array<{ p: PeopleInfo; lng: number; lat: number; cells: number }> = [];
  private year = 0;
  private layers: Record<LayerId, boolean> = {
    political: true, peoples: true, sites: true, rulers: true, figures: true, events: true, cities: true, labels: true,
  };
  private selectedKey: string | null = null;
  private frame = 0;
  private dirty = true;
  /** Horizontal window this overlay may place in, in canvas px. Compare mode
   *  gives each side of the split its own window so no label crosses the seam. */
  private xMin = -Infinity;
  private xMax = Infinity;
  /** Compare mode reads the shape of realms, not the people in them. */
  private labelsOnly = false;
  private hoveredKey: string | null = null;
  private covers: Box[] = [];
  private measuredAt = 0;
  private later = 0;
  /** what is chosen depends on the zoom, in quarter steps */
  private band = -1;
  private seas: { el: HTMLElement; at: (typeof SEAS)[number]; w: number; h: number }[] = [];
  private sweep = 0;
  /** a place the reader searched for */
  private pin: { name: string; lng: number; lat: number } | null = null;

  constructor(map: maplibregl.Map, cb: OverlayCallbacks) {
    this.map = map;
    this.cb = cb;
    this.root = document.createElement("div");
    this.root.className = "overlay";
    map.getContainer().appendChild(this.root);
    for (const at of SEAS) {
      const el = document.createElement("div"), two = at[0].split("\n");
      el.className = "ov-sea";
      el.textContent = at[0];
      el.style.opacity = "0";
      this.root.appendChild(el);
      this.seas.push({ el, at, w: Math.max(...two.map((t) => t.length)) * 8, h: two.length * 17 });
    }

    const onMove = () => this.schedule();
    map.on("move", onMove);
    map.on("zoom", onMove);
    const onSettle = () => this.look();
    map.on("moveend", onSettle);
    map.on("zoomend", onSettle);
    map.on("resize", () => { this.sampleVisibleRealms(); this.schedule(); });
    this.schedule();
  }

  /** Looks again at what is where, and writes the names anew. */
  look(): void { if (!this.away) { this.sampleVisibleRealms(); this.schedule(); } }

  private away = false;
  /** While time moves only the seas are named, and nothing is read. */
  hush(away: boolean): void {
    this.away = away;
    this.root.classList.toggle("is-away", away);
    if (away) this.clearHover(); else this.look();
  }

  setEntities(entities: Entity[]): void {
    this.byDecade = indexByDecade(entities);
    this.dirty = true;
    this.schedule();
  }
  setPolities(polities: PolitySummary[]): void {
    this.polityByGroup = new Map(polities.map((p) => [p.group, p]));
    this.sampleVisibleRealms();
    this.dirty = true;
    this.schedule();
  }
  setYear(year: number): void {
    this.year = year;
    this.dirty = true;
    // a marker under the cursor may vanish with the year; don't strand its tooltip
    this.clearHover();
    this.schedule();
  }

  private clearHover(): void {
    if (this.hoveredKey !== null) {
      this.hoveredKey = null;
      this.cb.onHover(null);
    }
  }
  setLayers(layers: Record<LayerId, boolean>): void { this.layers = layers; this.dirty = true; this.schedule(); }

  setXRange(min: number, max: number): void {
    if (min === this.xMin && max === this.xMax) return;
    this.xMin = min; this.xMax = max;
    this.clearHover();
    this.schedule();
  }

  setLabelsOnly(on: boolean): void {
    if (on === this.labelsOnly) return;
    this.labelsOnly = on;
    this.dirty = true;
    this.clearHover();
    this.schedule();
  }
  setSelectedKey(key: string | null): void { this.selectedKey = key; this.root.classList.toggle("has-chosen", key?.startsWith("L:") ?? false); this.schedule(); }

  setPin(pin: { name: string; lng: number; lat: number } | null): void {
    if (pin === this.pin) return;
    this.pin = pin;
    this.nodes.get("pin")?.el.remove();
    this.nodes.delete("pin");
    this.dirty = true;
    this.schedule();
  }

  /** Where the panels are. Looked up a few times a second at most, and once more after things settle. */
  private measure(): void {
    const now = performance.now();
    if (now - this.measuredAt > 200) {
      this.measuredAt = now;
      this.covers = [...document.querySelectorAll(COVERS)].map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0).map((r) => ({ l: r.left - 3, t: r.top - 3, r: r.right + 3, b: r.bottom + 3 }));
    }
  }
  /** Something opened or closed over the map. */
  refresh(): void {
    window.clearTimeout(this.later);
    this.later = window.setTimeout(() => { this.measuredAt = 0; this.schedule(); }, 260);
  }

  /**
   * Label placement from what is actually on screen.
   *
   * A realm's geometric centre is the wrong anchor once you zoom in: the centre
   * of Russia is nowhere near the screen when you are looking at Moscow, so the
   * label would vanish precisely when it matters. Instead we sample a coarse grid
   * of screen points, ask the map which realm sits under each, and anchor the
   * label at the mean of the points we actually hit. That also gives a true
   * measure of how much of the viewport a realm occupies, which is what decides
   * whether it earns a label at all.
   *
   * Run on moveend rather than per frame — it queries rendered features.
   */
  private sampleVisibleRealms(): void {
    const map = this.map;
    if (!map || statesOf(map) === null) {
      this.visibleSov = []; this.visibleSub = []; this.visiblePeople = []; return;
    }
    const canvas = map.getCanvas();
    const vw = canvas.clientWidth;
    const vh = canvas.clientHeight;
    if (vw === 0 || vh === 0) return;

    const zoom = map.getZoom();
    const STEP = 96;
    // Two accumulators per realm: every cell it occupies, and only the cells of
    // its homeland. A maritime empire's cells average out somewhere it does not
    // govern from — in 1850 that put "Portugal" across Brazil, "Denmark" across
    // Greenland and "Spain" across Mexico, each reading as a plain mistake.
    type Cell = { n: number; all: [number, number][]; home: [number, number][] };
    const sov = new Map<string, Cell>();
    const sub = new Map<string, { sx: number; sy: number; n: number; name: string; group: string }>();

    const folk = new Map<string, { p: PeopleInfo; sx: number; sy: number; n: number }>();

    for (let x = STEP / 2; x < vw; x += STEP) {
      for (let y = STEP / 2; y < vh; y += STEP) {
        let f;
        try {
          if (!onGlobe(map, [x, y])) continue;
          f = stateUnder(map, [x, y]);
        } catch { continue; }
        if (!f) {
          for (const p of peoplesUnder(map, [x, y])) {
            const t = folk.get(p.name) ?? { p, sx: 0, sy: 0, n: 0 };
            t.sx += x; t.sy += y; t.n++;
            folk.set(p.name, t);
          }
          continue;
        }
        const props = f.properties as Record<string, unknown>;
        const group = String(props.__group || "");
        if (!group) continue;
        let e = sov.get(group);
        if (!e) { e = { n: 0, all: [], home: [] }; sov.set(group, e); }
        e.all.push([x, y]); e.n++;

        const own = String(props.NAME || "");
        if (own === group) e.home.push([x, y]);
        if (own && own !== group) {
          const key = group + "|" + own;
          let t = sub.get(key);
          if (!t) { t = { sx: 0, sy: 0, n: 0, name: own, group }; sub.set(key, t); }
          t.sx += x; t.sy += y; t.n++;
        }
      }
    }

    // room for the whole name, and not under the year or the corners
    const roomy = (x: number, y: number) => x > 110 && x < vw - 110 && y > 50 && y < vh - 150;
    /** The spot really held by the state that is nearest the middle of all of them, so never in the sea between them. */
    const middle = (cells: [number, number][]) => {
      const mx = cells.reduce((s, c) => s + c[0], 0) / cells.length, my = cells.reduce((s, c) => s + c[1], 0) / cells.length;
      const good = cells.filter(([x, y]) => roomy(x, y));
      const [x, y] = (good.length ? good : cells).reduce((a, b) => (Math.hypot(b[0] - mx, b[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? b : a));
      return map.unproject([x, y]);
    };

    let maxCells = 0;
    for (const e of sov.values()) if (e.n > maxCells) maxCells = e.n;

    const outSov: typeof this.visibleSov = [];
    for (const [group, e] of sov) {
      const p = this.polityByGroup.get(group);
      if (!p) continue;
      // Where the name sits, best source first.
      //
      // The realm's true homeland centroid is exact, computed from the geometry
      // rather than from a 96px sampling grid that misses Portugal entirely at
      // world scale — which is how "Portugal" ended up written across Brazil.
      // It is only usable while it is actually on screen, so sampled homeland
      // cells come next, and the mean of everything held is the last resort.
      let ll: { lng: number; lat: number };
      const homePt = p.hasHome ? map.project([p.lng, p.lat]) : null;
      const onScreen = homePt && facing(map, p.lng, p.lat)
        && roomy(homePt.x, homePt.y);
      if (onScreen) ll = { lng: p.lng, lat: p.lat };
      else ll = middle(e.home.length ? e.home : e.all);
      // Tier by share of *this view*, not of the whole world. Otherwise France
      // reads as minor next to a bold Kalmar Union while you are looking at France.
      const share = maxCells ? e.n / maxCells : 0;
      const tier: 0 | 1 | 2 = share >= 0.45 ? 0 : share >= 0.14 ? 1 : 2;
      outSov.push({ p, lng: ll.lng, lat: ll.lat, cells: e.n, tier });
    }
    outSov.sort((a, b) => b.cells - a.cells);
    this.visibleSov = outSov;

    const outSub: typeof this.visibleSub = [];
    for (const t of sub.values()) {
      // A vassal earns its name with real presence, and at world scale not at
      // all: "Jaru" naming the whole of Australia is the right name at entirely
      // the wrong altitude.
      // At world scale a subject does not name itself at all: "Jaru" written
      // across Australia is the right name at entirely the wrong altitude.
      if (zoom < 2.4) continue;
      if (t.n < (zoom < 3.2 ? 3 : 2)) continue;
      const p = this.polityByGroup.get(t.group);
      const ll = map.unproject([t.sx / t.n, t.sy / t.n]);
      outSub.push({
        name: t.name, group: t.group, color: p ? p.color : "#888",
        lng: ll.lng, lat: ll.lat, cells: t.n,
      });
    }
    outSub.sort((a, b) => b.cells - a.cells);
    this.visibleSub = outSub;

    const clear = (x: number, y: number) => {
      try { return !stateUnder(map, [x, y]); } catch { return false; }
    };
    this.visiblePeople = [...folk.values()].map(({ p, sx, sy, n }) => {
      // the middle of the homeland if it is on screen and no state covers it, else the middle of what shows
      const mid = map.project([p.lng, p.lat]);
      const good = facing(map, p.lng, p.lat) && mid.x > 0 && mid.x < vw && mid.y > 0 && mid.y < vh && clear(mid.x, mid.y);
      const at = good ? { lng: p.lng, lat: p.lat } : map.unproject([sx / n, sy / n]);
      return { p, lng: at.lng, lat: at.lat, cells: n };
    });

    this.dirty = true;
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.away) this.drawSeas([]); else this.render();
    });
  }

  /** Rebuild the candidate pool. Only when year / data / layers change. */
  private rebuild(): void {
    const c: Candidate[] = [];

    if (this.layers.labels) {
      const CELL_AREA = 96 * 96, zoom = this.map.getZoom();
      const minArea = labelMinArea(zoom);
      // far out the big states are known without asking the map what is where, so their names stay right while the globe turns
      const far = zoom < FAR ? [...this.polityByGroup.values()].filter((p) => p.tier < (zoom < 2 ? 1 : 2) && p.hasHome).map((p) => ({ p, lng: p.lng, lat: p.lat, cells: p.area / 20, tier: (p.tier === 0 ? 1 : 2) as 1 | 2 })) : null;
      for (const v of far ?? this.visibleSov) {
        // A realm is named if it fills enough of this view, or if it is one of
        // the handful of world powers of its year by total extent. The second
        // test is what keeps Britain and France on a world map where they are
        // physically small but politically anything but.
        const isWorldPower = v.p.tier === 0;
        if (!far && !isWorldPower && v.tier !== 0 && v.cells * CELL_AREA < minArea) continue;
        const base = v.tier === 0 ? 950 : v.tier === 1 ? 640 : 420;
        const t = lines(v.p.name, `t${v.tier}`);
        c.push({
          key: `L:${v.p.group}`,
          kind: "label",
          lng: v.lng, lat: v.lat,
          weight: base + Math.min(110, v.cells * 6),
          w: t.w, h: t.h, text: t.text,
          polity: v.p,
          tier: v.tier,
        });
      }
      // subjects sit beneath every sovereign in the ordering, so they fill in
      // only once the sovereigns have taken the space they need
      for (const v of zoom < 3.4 ? [] : this.visibleSub) {
        c.push({
          key: `S:${v.group}|${v.name}`,
          kind: "label",
          lng: v.lng, lat: v.lat,
          weight: 300 + Math.min(80, v.cells * 5),
          w: wide(v.name, "sub") + 10, h: 19,
          subject: v,
        });
      }
    }

    // named peoples come after every state, and wide labels after every named people
    if (this.layers.labels && this.layers.peoples) {
      const near = this.map.getZoom() >= 3.7;
      for (const v of this.map.getZoom() < 2.9 ? [] : this.visiblePeople) {
        const broad = v.p.kind === "broad";
        if (!near && v.cells < (broad ? 3 : 2)) continue;
        const t = lines(shortName(v.p), "people");
        c.push({
          key: `P:${v.p.name}`,
          kind: "label",
          lng: v.lng, lat: v.lat,
          weight: (broad ? 200 : 260) + Math.min(39, v.cells * 3),
          w: t.w, h: t.h, text: t.text,
          people: v.p,
        });
      }
    }

    const far = this.map.getZoom() < 5.6, faces = this.map.getZoom() < FACES_ONLY;
    for (const e of this.byDecade.get(Math.floor(this.year / 10)) ?? []) {
      if (!activeAt(e, this.year)) continue;
      if (e.kind === "ruler" && !this.layers.rulers) continue;
      if (e.kind === "figure" && !this.layers.figures) continue;
      if (e.kind === "event" && !this.layers.events) continue;
      if (e.kind === "city" && !this.layers.cities) continue;
      if (far && e.kind === "event" && LASTING.has(e.category ?? "")) continue;
      if (faces && (e.kind === "ruler" || e.kind === "figure") && !e.portrait) continue;
      const size = e.kind === "city" ? 16 : markSize(e), at = placeIn(e, this.year);
      const weight =
        e.kind === "ruler" ? 700 + e.prominence * 2
        : e.kind === "figure" ? 660 + e.prominence * 2
        : e.kind === "city" ? 700 + e.prominence * 2
        : 520 + e.prominence * 1.5;
      c.push({
        key: `${e.kind[0].toUpperCase()}:${e.id}`,
        kind: e.kind as Kind,
        lng: at.lng, lat: at.lat,
        weight,
        w: size + 6, h: size + 6,
        entity: e,
      });
    }

    if (this.pin) c.push({ key: "pin", kind: "city", lng: this.pin.lng, lat: this.pin.lat, weight: 5000, w: 22, h: 22 });

    // Sorted so the render pass can stop as soon as a budget is filled: the
    // best-documented candidates are the ones it reaches first. Labels sort
    // above everything because they carry no prominence and are budgeted
    // separately, by MAX_LABELS.
    c.sort((a, b) => {
      if ((a.key === "pin") !== (b.key === "pin")) return a.key === "pin" ? -1 : 1;
      if ((a.kind === "label") !== (b.kind === "label")) return a.kind === "label" ? -1 : 1;
      return (b.entity?.prominence ?? 0) - (a.entity?.prominence ?? 0);
    });

    this.candidates = c;
    this.dirty = false;
  }

  private render(): void {
    const map = this.map;
    if (!map || !map.getCanvas()) return;
    const band = Math.floor(map.getZoom() * 4);
    if (this.dirty || band !== this.band) { this.band = band; this.rebuild(); }
    this.measure();

    const zoom = map.getZoom();
    const canvas = map.getCanvas();
    const vw = canvas.clientWidth;
    const vh = canvas.clientHeight;

    // 1. project, cull to viewport, and take each kind's best until its budget
    //    is spent. Candidates arrive in prominence order (see rebuild), so the
    //    walk can stop early: at world scale it settles after a few dozen
    //    projections however many people the year holds.
    const budget = {
      person: peopleBudget(zoom),
      event: eventBudget(zoom),
      city: cityBudget(zoom),
    };
    const taken = { person: 0, event: 0, city: 0 };
    const slot = (k: Candidate["kind"]) =>
      k === "event" ? "event" as const : k === "city" ? "city" as const : "person" as const;

    const xLo = Math.max(0, this.xMin);
    const xHi = Math.min(vw, this.xMax);

    const visible: Placed[] = [];
    for (let cand of this.candidates) {
      if (this.labelsOnly && cand.kind !== "label" && cand.key !== "pin") continue;
      const s = cand.kind === "label" ? null : slot(cand.kind);
      if (s && taken[s] >= budget[s]) continue;
      if (!facing(map, cand.lng, cand.lat, leastFace(cand.kind))) continue;
      const pt = map.project([cand.lng, onMap(cand.lat)]);
      if (cand.entity) {
        const long = wide(nameOf(cand.entity), "name"), most = nameWidth();
        cand = cand.kind === "city" ? { ...cand, w: long + 18 } : { ...cand, w: Math.max(cand.w, Math.min(most, long) + 6), h: cand.h + (long > most ? 34 : 18) };
      } else if (cand.key === "pin") cand = { ...cand, w: wide(this.pin!.name, "pin") + 30 };
      if (cand.kind === "label") {
        // a label must fit fully inside its window, or it reads as clipped text
        const m = 10;
        if (
          pt.x - cand.w / 2 < xLo + m || pt.x + cand.w / 2 > xHi - m ||
          pt.y - cand.h / 2 < m || pt.y + cand.h / 2 > vh - m
        ) continue;
      } else if (pt.x < xLo || pt.x > xHi || pt.y < 0 || pt.y > vh) {
        continue;
      }
      const city = cand.kind === "city", mark = cand.kind !== "label" && !city;
      let ox = city ? cand.w / 2 - 4 : 0;
      // near an edge the name moves aside, so that it can always be read whole
      if (city && pt.x + cand.w > xHi - 4) ox = -ox;
      else if (mark) ox = Math.max(xLo + 4 + cand.w / 2 - pt.x, 0) + Math.min(xHi - 4 - cand.w / 2 - pt.x, 0);
      const oy = mark ? (cand.h - markSize(cand.entity!)) / 2 : 0;
      const l = pt.x + ox - cand.w / 2, t = pt.y + oy - cand.h / 2;
      if (cand.key !== this.selectedKey && this.covers.some((q) => l < q.r && l + cand.w > q.l && t < q.b && t + cand.h > q.t)) continue;
      if (s && cand.key !== "pin") taken[s]++;
      visible.push({ ...cand, x: pt.x, y: pt.y, ox, oy });
    }

    // 2. priority order, then greedy collision.
    //
    // Cities come after people at every zoom: the source has 1,700 of them, and
    // they would otherwise hide whoever sat in one, Augustus under "Rome". Close
    // in they still come before the names of small realms, which the fill shows.
    const cityRank = zoom >= 3.5 ? 540 : 100;
    // At world and continental scale the political geography outranks any one
    // person: a portrait of Lincoln was winning the space over "United States
    // of America", leaving the country it sits in unnamed. Close in, that
    // inverts — the realm is obvious from the fill and the person is the fact.
    const labelBoost = zoom < 3 ? 520 : 0;
    const rank = (c: Placed) =>
      (c.kind === "city" && c.entity ? cityRank + c.entity.prominence : c.weight)
      // far out a face says more than a name; close in the name of a big state comes before anyone in it
      + (c.kind === "label" ? zoom >= 3 && c.polity && (c.tier ?? 2) < 2 ? 500 : 0 : 0)
      + (c.entity?.portrait && c.entity.prominence >= 88 ? labelBoost * 1.2 : 0)
      // what already stands there is not pushed off by its equal, or names would flicker while the globe turns
      + (this.nodes.get(c.key)?.out === 0 ? 60 : 0);
    const chosen = (c: Placed) => (c.key === this.selectedKey ? 1 : 0); // what was picked is never written over
    visible.sort((a, b) => chosen(b) - chosen(a) || rank(b) - rank(a));
    const placed: Placed[] = [];
    let markerCount = 0;
    let labelCount = 0;
    const labels = labelBudget(zoom);

    for (const item of visible) {
      const isLabel = item.kind === "label";
      if (isLabel && labelCount >= labels) continue;
      if (!isLabel && markerCount >= MAX_MARKERS) continue;

      const free = (dy: number) => {
        const left = item.x + item.ox - item.w / 2, top = item.y + item.oy + dy - item.h / 2;
        return !placed.some((q) =>
          left < q.x + q.ox + q.w / 2 && left + item.w > q.x + q.ox - q.w / 2 &&
          top < q.y + q.oy + q.h / 2 && top + item.h > q.y + q.oy - q.h / 2);
      };
      // the name of a state may step up or down a little to make room for a face
      const step = isLabel && item.polity ? (zoom < FAR ? [0, 20, -20] : [0, 24, -24, 44, -44]).find(free) : free(0) ? 0 : undefined;
      const hit = step === undefined;
      if (step) item.y += step;
      // the selected item always survives collision
      if (hit && item.key !== this.selectedKey) continue;
      placed.push(item);
      if (isLabel) labelCount++; else markerCount++;
    }

    this.drawSeas(placed);

    // 3. put it on the page. Nothing pops: what is new comes in slowly, and what
    //    has to go fades where it stands before it is taken away.
    const keep = new Set<string>(), now = performance.now();
    for (const item of placed) {
      keep.add(item.key);
      let n = this.nodes.get(item.key);
      if (!n) {
        const el = this.build(item);
        el.style.opacity = "0";
        this.root.appendChild(el);
        n = { el, item, out: 0 };
        this.nodes.set(item.key, n);
        void el.offsetWidth; // so that the browser sees it empty first
      }
      n.item = item;
      n.out = 0;
      this.put(n.el, item);
      if (item.kind === "city") n.el.classList.toggle("is-left", item.ox < 0);
      else if (item.entity) n.el.style.setProperty("--dx", `${Math.round(item.ox)}px`);
      n.el.classList.toggle("is-selected", item.key === this.selectedKey);
    }
    let fading = false;
    for (const [key, n] of this.nodes) {
      if (keep.has(key)) continue;
      if (!n.out) {
        if (this.hoveredKey === key) this.clearHover();
        n.out = now;
        n.el.style.opacity = "0";
        n.el.style.pointerEvents = "none";
      }
      if (now - n.out > GONE) { n.el.remove(); this.nodes.delete(key); continue; }
      fading = true;
      // it still belongs to its place on the ground
      const at = map.project([n.item.lng, onMap(n.item.lat)]);
      this.put(n.el, { ...n.item, x: at.x, y: at.y }, 0);
    }
    if (fading) { window.clearTimeout(this.sweep); this.sweep = window.setTimeout(() => this.schedule(), GONE + 30); }
  }

  /** The seas give way to every other name. */
  private drawSeas(placed: Placed[]): void {
    const zoom = this.map.getZoom();
    for (const { el, at: [, lng, lat], w, h } of this.seas) {
      const o = zoom > 6 || !this.layers.labels ? 0 : Math.min(1, (face(this.map, lng, lat) - 0.6) / 0.14) * 0.9;
      let on = o > 0;
      if (on) {
        const { x, y } = this.map.project([lng, lat]);
        const over = (l: number, t: number, r: number, b: number) => x - w / 2 < r && x + w / 2 > l && y - h / 2 < b && y + h / 2 > t;
        on = !this.covers.some((q) => over(q.l, q.t, q.r, q.b)) && !placed.some((q) => over(q.x + q.ox - q.w / 2, q.y + q.oy - q.h / 2, q.x + q.ox + q.w / 2, q.y + q.oy + q.h / 2));
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
      el.style.opacity = on ? o.toFixed(2) : "0";
    }
  }

  /** Puts a mark where it belongs. Towards the edge of the globe it gets fainter, and is gone before it could hang over the rim. */
  private put(el: HTMLElement, item: Placed, seen = 1): void {
    const anchor = item.kind === "city" ? (item.ox < 0 ? "translate(calc(3.5px - 100%), -50%)" : "translate(-3.5px, -50%)")
      : item.kind === "label" ? "translate(-50%, -50%)" : "translate(-50%, calc(var(--mark, 32px) / -2))";
    el.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) ${anchor}`;
    if (!seen) return;
    const least = leastFace(item.kind), o = Math.min(1, (face(this.map, item.lng, item.lat) - least) / 0.14);
    el.style.opacity = o.toFixed(2);
    el.style.pointerEvents = "";
  }

  private buildPin(): HTMLElement {
    const el = document.createElement("div");
    el.className = "ov-marker ov-marker--city ov-marker--pin is-named";
    el.innerHTML = '<span class="ov-marker__shape ov-marker__dot"></span><span class="ov-marker__name"></span>';
    el.lastElementChild!.textContent = this.pin!.name;
    return el;
  }

  private build(item: Candidate): HTMLElement {
    if (item.key === "pin") return this.buildPin();
    if (item.kind === "label") {
      if (item.people) return this.buildPeopleLabel(item.people, item.text!);
      return item.subject
        ? this.buildSubjectLabel(item.subject)
        : this.buildLabel(item.polity!, item.tier ?? 2, item.text!);
    }
    return this.buildMarker(item.entity!, item.kind);
  }

  private buildPeopleLabel(p: PeopleInfo, text: string): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `ov-label ov-label--t2 ov-label--people${p.kind === "broad" ? " ov-label--broad" : ""}`;
    el.textContent = text;
    el.addEventListener("click", (ev) => { ev.stopPropagation(); this.cb.onSelectPeople(p); });
    el.addEventListener("pointerenter", (ev) => {
      this.hoveredKey = `P:${p.name}`;
      this.cb.onHover({ name: p.name, subtitle: peopleKind(p), color: p.color, x: (ev as PointerEvent).clientX, y: (ev as PointerEvent).clientY });
    });
    el.addEventListener("pointerleave", () => this.clearHover());
    return el;
  }

  private buildSubjectLabel(v: { name: string; group: string; color: string }): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ov-label ov-label--sub";
    el.textContent = v.name;
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const p = this.polityByGroup.get(v.group);
      if (p) this.cb.onSelectPolity({ ...p, name: v.name, group: v.group });
    });
    el.addEventListener("pointerenter", (ev) => {
      this.hoveredKey = `S:${v.group}|${v.name}`;
      this.cb.onHover({
        name: v.name,
        subtitle: v.group !== v.name ? `Subject to ${v.group}` : undefined,
        color: v.color,
        x: (ev as PointerEvent).clientX,
        y: (ev as PointerEvent).clientY,
      });
    });
    el.addEventListener("pointerleave", () => this.clearHover());
    return el;
  }

  private buildLabel(p: PolitySummary, tier: 0 | 1 | 2, text: string): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    const people = isCultureArea(p.name);
    el.className = `ov-label ov-label--t${tier}${people ? " ov-label--people" : ""}`;
    el.textContent = text;
    el.setAttribute("aria-label", `${p.name}, ${people ? "a people" : p.tier === 0 ? "large state" : p.tier === 1 ? "medium state" : "small state"}`);
    el.addEventListener("click", (ev) => { ev.stopPropagation(); this.cb.onSelectPolity(p); });
    el.addEventListener("pointerenter", (ev) => {
      this.hoveredKey = `L:${p.group}`;
      this.cb.onHover({
        name: p.name,
        subtitle: people
          ? "A people, not a state"
          : p.tier === 0 ? "Large state" : p.tier === 1 ? "Medium state" : "Small state",
        detail: undefined,
        color: p.color,
        x: (ev as PointerEvent).clientX,
        y: (ev as PointerEvent).clientY,
      });
    });
    el.addEventListener("pointerleave", () => this.clearHover());
    return el;
  }

  private buildMarker(e: Entity, kind: Kind): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `ov-marker ov-marker--${kind}`;
    el.style.setProperty("--mark", `${Math.round(markSize(e))}px`);
    if (faceless(e)) el.classList.add("ov-marker--plain");
    // who they are, in the source's own few words
    const about = kind === "event" ? `event, ${spanText(e)}` : kind === "city" ? "city" : e.description?.replace(/\s*\([^)]*\)\s*$/, "") || (kind === "ruler" ? `ruler, ${e.category ?? ""}` : "");
    el.setAttribute("aria-label", about ? `${e.name}, ${about}` : e.name);

    const dot = document.createElement("span");
    dot.className = "ov-marker__shape";

    if (kind === "city") {
      // a settlement reads as a place, not a person: a survey dot, always named
      dot.classList.add("ov-marker__dot");
    } else if (faceless(e)) {
      // no picture: the name says it
    } else if (e.portrait) {
      const img = document.createElement("img");
      img.className = "ov-marker__img";
      const { src, style } = portrait(e.portrait);
      img.src = src;
      Object.assign(img.style, style);
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.onerror = () => {
        img.remove();
        dot.insertAdjacentHTML("beforeend", iconSvg(kind === "ruler" ? "ruler" : figureIcon(e.category), 15));
      };
      dot.appendChild(img);
    } else {
      if (kind !== "event") dot.insertAdjacentHTML("beforeend", iconSvg(kind === "ruler" ? "ruler" : figureIcon(e.category), 15));
    }
    el.appendChild(dot);

    const label = document.createElement("span");
    label.className = "ov-marker__name";
    label.textContent = nameOf(e);
    el.appendChild(label);

    el.addEventListener("click", (ev) => { ev.stopPropagation(); this.cb.onSelectEntity(e); });
    el.addEventListener("pointerenter", (ev) => {
      this.hoveredKey = `${e.kind[0].toUpperCase()}:${e.id}`;
      const words = placeIn(e, this.year).words;
      const years = e.kind === "event" && e.startYear === e.endYear
        ? undefined
        : spanText(e) + (words && `, ${words}`);
      this.cb.onHover({
        name: e.name,
        subtitle: e.category,
        detail: years,
        x: (ev as PointerEvent).clientX,
        y: (ev as PointerEvent).clientY,
      });
    });
    el.addEventListener("pointerleave", () => this.clearHover());
    return el;
  }

  destroy(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    window.clearTimeout(this.later);
    window.clearTimeout(this.sweep);
    this.nodes.forEach((n) => n.el.remove());
    this.nodes.clear();
    this.root.remove();
  }
}
