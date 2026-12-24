import { loadFor, lostSome } from "../data/entities";
import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { baseStyle, dress } from "./mapStyle";
import { between, homeZoom, onGlobe, padding } from "./frame";
import { GroundPainter, partFor, peoplesUnder, siteUnder } from "./ground";
import { GlobeLayer } from "./globe/layer";
import { loadPictures } from "./globe/baked";
import { readCoast, setStates, stateNames, statesOf, stateUnder } from "./world";
import { storyById } from "../data/stories";
import { pickAt } from "./pick";
import { loadSnapshot } from "./borders";
import { OverlayEngine, onMap } from "./overlay";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { store, select } from "../app/store";
import { clock } from "../timeline/clock";
import { holdTime } from "../timeline/hand";
import { peopleKind } from "./kinds";
import { goHere } from "../here/go";
import { spin } from "./spin";
import { bringInTerrain } from "./terrain";
import { placeIn, spanYears, still } from "../util";
import { keep } from "../data/fetch";
import type { Entity, PolitySummary } from "../types";

/** Once the page has put its panels where they belong. */
const settled = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(f));

/** Lets search, stories and panels move the globe. */
export const mapController = {
  map: null as maplibregl.Map | null,
  overlay: null as OverlayEngine | null,
  globe: null as GlobeLayer | null,
  /** counts the moves asked for, so that making room for a panel never interrupts one */
  moves: 0,
  flyTo(lng: number, lat: number, zoom?: number, atOnce = false) {
    const m = this.map;
    if (!m) return;
    this.moves++;
    settled(() => {
      const target = { center: [lng, onMap(lat)] as [number, number], zoom: zoom ?? Math.max(m.getZoom(), 4.2), padding: padding(), essential: true };
      if (atOnce || still()) m.easeTo({ ...target, duration: 0 });
      else m.flyTo({ ...target, speed: 0.62, curve: 1.3, maxDuration: 5200 });
    });
  },
  /** The whole globe, turned to a place. */
  home(lng?: number, lat?: number, ms = 2600) {
    const m = this.map;
    if (!m) return;
    this.moves++;
    settled(() => {
      const c = m.getCenter(), to: [number, number] = [lng ?? c.lng, Math.max(-50, Math.min(50, lat ?? c.lat))];
      m.easeTo({ center: to, zoom: homeZoom(to[1]), padding: padding(), duration: still() ? 0 : ms, essential: true });
    });
  },
  /** Turns the globe while history plays, without changing how close it is. */
  turnTo(lng: number, lat: number, ms: number) {
    const m = this.map;
    if (!m) return;
    this.moves++;
    const far = m.getZoom() < homeZoom(m.getCenter().lat) + 0.6;
    const to: [number, number] = [lng, far ? Math.max(-35, Math.min(42, lat)) : onMap(lat)];
    m.easeTo({ center: to, ...(far ? { zoom: homeZoom(to[1]) } : {}), duration: still() ? 0 : ms, essential: true });
  },
  /** Resolves once the year on screen is really on the globe. Gives up after four seconds. */
  caughtUp(): Promise<void> {
    const since = performance.now();
    return new Promise((done) => {
      const look = () => {
        const y = store.get().year;
        if ((this.globe?.holds(y) && !clock.moving && this.map && statesOf(this.map) === y) || performance.now() - since > 4000) done();
        else window.setTimeout(look, 60);
      };
      look();
    });
  },
  /** Both ends of a pair, in the free part of the screen. */
  frameBoth(a: [number, number], b: [number, number], ms = 1800): void {
    const m = this.map;
    if (!m) return;
    this.moves++;
    settled(() => m.easeTo({ ...between(a, b), padding: padding(), duration: still() ? 0 : ms, essential: true }));
  },
  /** A panel opened or closed: move the globe to the middle of what is left. */
  makeRoom() {
    const m = this.map, asked = this.moves;
    if (!m) return;
    settled(() => {
      if (asked !== this.moves) return;
      // on its way somewhere: arrive first, then make room
      if (m.isEasing()) { void m.once("moveend", () => this.makeRoom()); return; }
      const far = m.getZoom() < homeZoom(m.getCenter().lat) + 0.25 || m.getZoom() < 2.4;
      m.easeTo({ padding: padding(), ...(far ? { zoom: homeZoom(m.getCenter().lat) } : {}), duration: still() ? 0 : 1100, essential: true });
    });
  },
  /** Frame a state on its own land; its size gives a sensible zoom. */
  frameEntity(e: Entity) { if (!e.wide) { const at = placeIn(e, store.get().year); this.flyTo(at.lng, at.lat, 4.6); } },
  framePolity(p: Pick<PolitySummary, "lng" | "lat" | "area" | "mid">) {
    const z = p.area > 400 ? 2.6 : p.area > 80 ? 3.6 : p.area > 12 ? 4.6 : 5.6;
    this.flyTo(...(p.mid ?? [p.lng, p.lat]), z);
  },
};

/** Where the globe faces when nothing else says so. */
const START: [number, number] = [58, 20];
/** The pictures of the prepared years, asked for as soon as the page opens. Both maps are painted from them. */
export const pictures = keep(async () => { const p = await loadPictures((part) => store.set({ loaded: part })); readCoast(p.land); return p; });

export default function HistoricalMap() {
  const ref = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<OverlayEngine | null>(null);
  const shownSnapshot = useRef<number | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const s = store.get();

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: ref.current,
        style: baseStyle(),
        center: START,
        zoom: homeZoom(START[1]),
        minZoom: 0,
        maxZoom: 9,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        renderWorldCopies: false,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        maxPitch: 0,
        // the globe is drawn with WebGL2; without it we say so, instead of showing an empty ball
        canvasContextAttributes: { contextType: "webgl2" },
        // the arrow keys belong to time. App.tsx turns the globe with shift
        keyboard: false,
      });
    } catch (e) {
      console.error(e);
      store.set({ fault: "no-map", loadingMap: false });
      return;
    }
    // a phone short of memory takes the drawing surface away, and usually gives it back
    let gone = 0;
    map.on("webglcontextlost", () => { gone = window.setTimeout(() => store.set({ fault: "lost" }), 5000); });
    map.on("webglcontextrestored", () => {
      window.clearTimeout(gone);
      if (store.get().fault === "lost") store.set({ fault: null });
    });
    mapRef.current = map;
    mapController.map = map;
    // for the tests: what is on the globe, and where the clock is
    Object.assign(window, { __map: map, __states: () => stateNames(map), __clock: clock });
    map.touchZoomRotate.disableRotation();
    map.scrollZoom.setWheelZoomRate(1 / 620);
    map.setPadding(padding());
    // the terrain and the rivers come from elsewhere; without them our own lighter ones stay, and that is no fault to report
    map.on("error", (e) => {
      if (!/^(terrain|rivers)$/.test((e as unknown as { sourceId?: string }).sourceId ?? "")) console.error(e.error);
      // when the last piece awaited is one that failed, the map stops without ever saying that it is idle; one more frame makes it say so
      map.triggerRepaint();
    });
    const light = bringInTerrain(map);
    let rest: (() => void) | null = null;

    const overlay = new OverlayEngine(map, {
      onSelectEntity: (e) => select({ kind: "entity", entity: e }),
      onSelectPolity: (p) => {
        select({
          kind: "polity", name: p.name, group: p.group, color: p.color,
          tier: p.tier, area: p.area, lng: p.lng, lat: p.lat,
          snapshotYear: shownSnapshot.current ?? store.get().year,
        });
      },
      onSelectPeople: (p) => select({ kind: "people", people: p, others: [] }),
      onHover: (info) => store.set({ hover: info }),
    });
    overlayRef.current = overlay;
    mapController.overlay = overlay;

    map.on("zoom", () => store.set({ zoom: map.getZoom() }));

    // the room around the globe belongs to time
    const letGo = holdTime(ref.current, clock, {
      free: (x, y) => !store.get().sky && !onGlobe(map, [x, y]),
      begin: () => store.set({ playing: false, opening: false }),
    });
    let clicks = 0;
    map.on("click", (ev) => {
      const click = ++clicks;
      if (store.get().sky) return;
      if (!onGlobe(map, ev.point)) { select(null); return; }
      if (store.get().page === "here") { void goHere(ev.lngLat.lng, ev.lngLat.lat); return; }
      pickAt(map, ev, store.get().year, shownSnapshot.current ?? store.get().year, () => click === clicks);
    });
    let hoverGroup = "";
    const unhover = () => {
      hoverGroup = "";
      map.getCanvas().style.cursor = "";
      mapController.globe?.hover({});
      if (store.get().compareYear === null) store.set({ hover: null });
    };
    map.on("mousemove", (ev) => {
      if (store.get().sky) return;
      if (statesOf(map) === null) return;
      if (clock.moving || !onGlobe(map, ev.point)) { if (hoverGroup) unhover(); return; }
      const site = siteUnder(map, ev.point);
      const f = site ? null : stateUnder(map, ev.point);
      if (!f) {
        const people = site ? undefined : peoplesUnder(map, ev.point)[0];
        const key = site ? `site:${site.lng},${site.lat}` : people ? `people:${people.name}` : "";
        if (!key) { if (hoverGroup) unhover(); return; }
        if (key !== hoverGroup) {
          hoverGroup = key;
          map.getCanvas().style.cursor = "pointer";
          mapController.globe?.hover({ people: people?.name });
        }
        if (store.get().compareYear === null) {
          store.set({ hover: {
            name: site ? (site.blurred || !site.name ? "Dated sites" : site.name) : people!.name,
            subtitle: site ? `Radiocarbon, ${spanYears(site.from, site.to)}` : peopleKind(people!),
            color: people?.color,
            x: ev.originalEvent.clientX, y: ev.originalEvent.clientY,
          } });
        }
        return;
      }
      const p = (f?.properties || {}) as Record<string, string>;
      const group = String(p.__group || "");
      map.getCanvas().style.cursor = group ? "pointer" : "";
      if (group !== hoverGroup) {
        hoverGroup = group;
        mapController.globe?.hover({ group: group || undefined });
      }
      if (group && store.get().compareYear === null) {
        store.set({
          hover: {
            name: String(p.__name || p.NAME || group),
            subtitle: p.SUBJECTO && p.SUBJECTO !== p.NAME ? `Subject to ${p.SUBJECTO}` : undefined,
            color: String(p.__color || ""),
            x: ev.originalEvent.clientX,
            y: ev.originalEvent.clientY,
          },
        });
      }
    });
    map.on("mouseout", unhover);

    // --- react to store changes imperatively (no React re-render on scrub) ---
    let lastYear = -Infinity;
    let lastLayers = s.layers;
    let lastSelection = s.selection;

    /**
     * Everything that keeps to the year in the store: the true borders, the
     * names, what can be tapped. Every await is a chance for an answer to come
     * out of order, so each load takes a number first and a superseded one
     * writes nothing.
     */
    const ground = new GroundPainter(map, () => overlay.look());
    const showLayers = (on: typeof s.layers) => { if (map.getLayer("sites")) map.setLayoutProperty("sites", "visibility", on.sites ? "visible" : "none"); };
    let loadSeq = 0;
    const applyYear = async (year: number) => {
      const seq = ++loadSeq;
      try {
        await drawYear(year, seq);
        if (seq === loadSeq && store.get().fault === "borders") store.set({ fault: null });
      } catch (e) {
        console.error(e);
        if (seq === loadSeq) store.set({ fault: "borders", loadingMap: false, playing: false });
      }
    };
    const drawYear = async (year: number, seq: number) => {
      overlay.setYear(year);
      void ground.show(year);
      const [manifest, peoples] = await Promise.all([loadManifest(), partFor("peoples", year).catch(() => undefined)]);
      if (seq !== loadSeq) return;
      const snap = nearestSnapshot(manifest, year);
      mapController.globe?.show({ year, file: snap.file, peoples: peoples && `data/${peoples}` });
      const { fc, polities } = await loadSnapshot(snap.file);
      if (seq !== loadSeq) return;
      shownSnapshot.current = snap.year;
      setStates(map, fc, year);
      overlay.setPolities(polities);
      store.set({ snapshotYear: snap.year, polities });
    };

    // nothing is read while the clock is on its way: its picture of the time between is all that shows
    const settle = () => { const y = store.get().year; if (y !== lastYear && mapController.globe) { lastYear = y; void applyYear(y); } };

    const choose = () => {
      const sel = store.get().selection;
      mapController.globe?.choose({ group: sel?.kind === "polity" ? sel.group : undefined, people: sel?.kind === "people" ? sel.people.name : undefined });
    };
    const sideOf = (x: typeof s) => (x.sky ? "sky" : x.selection || x.page ? "sheet" : x.story ? "story" : "");
    let side = sideOf(s);
    let lastAttempt = s.attempt;
    let lastCover = "";
    let lastTold = "";
    let atlas = s.atlas;
    const unsub = store.subscribe(() => {
      const st = store.get();
      const cover = `${st.selection?.kind}|${st.story?.id}|${st.year}|${st.playing}|${st.page}|${st.here?.at}`;
      if (cover !== lastCover) { lastCover = cover; overlay.refresh(); }
      if (st.attempt !== lastAttempt) { lastAttempt = st.attempt; void applyYear(st.year); }
      if (!clock.moving) settle();
      if (st.layers !== lastLayers) {
        lastLayers = st.layers;
        overlay.setLayers(st.layers);
        showLayers(st.layers);
      }
      if (st.selection !== lastSelection) {
        lastSelection = st.selection;
        const sel = st.selection;
        choose();
        if (!st.story) overlay.setPin(sel?.kind === "place" ? sel : null);
        overlay.setSelectedKey(
          sel
            ? sel.kind === "place" ? "pin" : sel.kind === "polity"
              ? `L:${sel.group}`
              : sel.kind === "people"
              ? `P:${sel.people.name}`
              : sel.kind !== "entity" ? null
              : `${sel.entity.kind[0].toUpperCase()}:${sel.entity.id}`
            : null,
        );
      }
      // a story is about one place: its pin and the states around it, without everybody else alive that year
      const told = st.story ? `${st.story.id}${st.story.index}` : "";
      if (told !== lastTold) {
        lastTold = told;
        const stop = st.story ? storyById(st.story.id)?.stops[st.story.index] : undefined;
        if (st.compareYear === null) overlay.setLabelsOnly(!!stop);
        overlay.setPin(stop ? { name: stop.place ?? "", lng: stop.lng, lat: stop.lat } : null);
      }
      if (st.atlas !== atlas) { atlas = st.atlas; mapController.globe?.wear(atlas); dress(map, atlas); light(atlas); }
      if (!st.opening && rest) { rest(); rest = null; }
      if (sideOf(st) !== side) { side = sideOf(st); mapController.makeRoom(); }
    });

    const onResize = () => { map.resize(); mapController.makeRoom(); };
    window.addEventListener("resize", onResize);

    // the globe follows the clock, and names stand back while it moves
    let away = false;
    const unclock = clock.listen((c) => {
      mapController.globe?.at(c.pos, c.moving);
      if (c.moving !== away) { away = c.moving; overlay.hush(away); if (away) unhover(); else window.setTimeout(() => { if (!clock.moving) settle(); }); }
    });

    // not "load": that one also waits for the terrain and the rivers, which are not ours and may be slow or missing
    const styled = new Promise<void>((done) => map.once("style.load", () => done()));
    void Promise.all([styled, pictures()]).then(([, p]) => {
      if (mapRef.current !== map) return;
      const globe = new GlobeLayer(p, true, { shown: () => { if (store.get().loadingMap) store.set({ loadingMap: false }); overlay.look(); } });
      globe.failed = (e) => { console.error(e); store.set({ fault: "borders", loadingMap: false, playing: false }); };
      mapController.globe = globe;
      globe.at(clock.pos, clock.moving);
      const st = store.get();
      globe.wear(st.atlas); dress(map, st.atlas); light(st.atlas);
      map.addLayer(globe, map.getStyle().layers[0]?.id);
      showLayers(st.layers);
      choose();
      overlay.setEntities(st.entities);
      settle();
      if (st.opening) rest = spin(map);
    }).catch((e) => { console.error(e); store.set({ fault: "borders", loadingMap: false }); });

    return () => {
      unsub();
      unclock();
      letGo();
      rest?.();
      window.removeEventListener("resize", onResize);
      overlay.destroy();
      map.remove();
      mapRef.current = null;
      mapController.map = null;
      mapController.overlay = null;
      mapController.globe = null;
    };
  }, []);

  // people and events for the years and the area on screen
  useEffect(() => {
    let timer = 0, asked = 0;
    const ask = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const map = mapRef.current;
        if (!map) return;
        if (clock.moving) { ask(); return; }
        const b = map.getBounds(), st = store.get(), mine = ++asked;
        const years = st.compareYear === null ? [st.year] : [st.year, st.compareYear];
        const list = await loadFor(years, { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom() });
        if (lostSome()) store.set((s) => (s.fault ? {} : { fault: "people" }));
        if (list && mine === asked) store.set({ entities: list });
        else if (list) ask(); // the view moved while this was on its way
      }, 180);
    };
    const map = mapRef.current;
    map?.on("moveend", ask);
    let year = store.get().year, other = store.get().compareYear, booted = store.get().booted, attempt = store.get().attempt;
    const stop = store.subscribe(() => {
      const st = store.get();
      if (st.year !== year || st.compareYear !== other || st.booted !== booted || st.attempt !== attempt) { attempt = st.attempt; year = st.year; other = st.compareYear; booted = st.booted; ask(); }
    });
    return () => { stop(); map?.off("moveend", ask); window.clearTimeout(timer); };
  }, []);

  // entities arrive asynchronously after first paint
  useEffect(() => {
    let last = store.get().entities;
    return store.subscribe(() => {
      const st = store.get();
      if (st.entities !== last) {
        last = st.entities;
        overlayRef.current?.setEntities(st.entities);
      }
    });
  }, []);

  return <div className="map" ref={ref} />;
}
