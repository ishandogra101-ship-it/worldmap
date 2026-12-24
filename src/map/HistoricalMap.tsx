import { loadFor, lostSome } from "../data/entities";
import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { baseStyle, LAYER_IDS, NO_MATCH, stateUnder } from "./mapStyle";
import { GroundPainter, peoplesUnder, siteUnder, whyBlank } from "./ground";
import { BorderPainter } from "./draw";
import { loadSnapshot } from "./borders";
import { OverlayEngine, onMap } from "./overlay";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { store, select } from "../app/store";
import { peopleKind } from "./kinds";
import { spanYears } from "../util";
import type { Entity, PolitySummary } from "../types";

/** Imperative handle so search, the palette and panels can drive the camera. */
export const mapController = {
  map: null as maplibregl.Map | null,
  overlay: null as OverlayEngine | null,
  flyTo(lng: number, lat: number, zoom?: number) {
    const m = this.map;
    if (!m) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // a panel often opens with the move, so wait until it is there and aim beside it
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = { center: [lng, onMap(lat)] as [number, number], zoom: zoom ?? Math.max(m.getZoom(), 4.2), offset: clearMiddle(), essential: true };
      if (reduce) m.easeTo({ ...target, duration: 0 });
      else m.flyTo({ ...target, speed: 1.1, curve: 1.42 });
    }));
  },
  /** Frame a realm using its label anchor; area gives a sensible zoom. */
  frameEntity(e: Entity) { if (!e.wide) this.flyTo(e.lng, e.lat, 4.6); },
  framePolity(p: PolitySummary) {
    const z = p.area > 400 ? 2.6 : p.area > 80 ? 3.6 : p.area > 12 ? 4.6 : 5.6;
    this.flyTo(p.lng, p.lat, z);
  },
};

/** How far the middle of the uncovered part of the map is from the middle of the screen. */
function clearMiddle(): [number, number] {
  const W = window.innerWidth, H = window.innerHeight;
  let top = 56, bottom = H, left = 0, right = W;
  const box = (q: string) => document.querySelector(q)?.getBoundingClientRect();
  const line = box(".timeline");
  if (line) bottom = line.top;
  for (const r of [box(".sheet"), box(".story")]) {
    if (!r) continue;
    if (r.width > W * 0.7) bottom = Math.min(bottom, r.top);
    else if (r.left > W / 2) right = Math.min(right, r.left);
    else left = Math.max(left, r.right);
  }
  if (bottom - top < 80) { top = 0; bottom = Math.max(bottom, 80); }
  return [(left + right) / 2 - W / 2, (top + bottom) / 2 - H / 2];
}

export default function HistoricalMap() {
  const ref = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<OverlayEngine | null>(null);
  const shownSnapshot = useRef<number | null>(null);
  const currentTheme = useRef(store.get().theme);

  useEffect(() => {
    if (!ref.current) return;
    const s = store.get();

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: ref.current,
        style: baseStyle(s.theme),
        center: [12, 22],
        zoom: s.zoom,
        minZoom: 1.0,
        maxZoom: 9,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        maxPitch: 0,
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
    (window as unknown as { __map?: maplibregl.Map }).__map = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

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

    let clicks = 0;
    map.on("click", (ev) => {
      const click = ++clicks;
      const site = siteUnder(map, ev.point);
      if (site) { select({ kind: "site", site }); return; }
      const f = stateUnder(map, ev.point);
      if (!f) {
        const [first, ...others] = peoplesUnder(map, ev.point);
        if (first) { select({ kind: "people", people: first, others }); return; }
        const { layers, year } = store.get();
        select(null);
        // the sea clears the selection; blank land says why it is blank
        const sea = map.queryRenderedFeatures(ev.point, { layers: ["sea"] }).length > 0;
        if (sea || !layers.political || !layers.peoples) return;
        void whyBlank(ev.lngLat.lng, ev.lngLat.lat, year).then((why) => {
          if (click === clicks && store.get().selection === null && store.get().year === year) select(why);
        });
        return;
      }
      const p = f.properties as Record<string, string | number>;
      const group = String(p.__group || "");
      if (!group) return;
      select({
        kind: "polity",
        name: String(p.__name || p.NAME || group),
        group,
        subjectTo: p.SUBJECTO ? String(p.SUBJECTO) : undefined,
        partOf: p.PARTOF ? String(p.PARTOF) : undefined,
        color: String(p.__color || "#888"),
        // tier 0 is the largest band, so `||` would read it as missing and
        // relabel every major realm as a small one
        tier: (p.__tier === undefined ? 2 : Number(p.__tier)) as 0 | 1 | 2,
        area: 0,
        lng: ev.lngLat.lng,
        lat: ev.lngLat.lat,
        snapshotYear: shownSnapshot.current ?? store.get().year,
      });
    });
    let hoverGroup = "";
    const unhover = () => {
      hoverGroup = "";
      map.getCanvas().style.cursor = "";
      if (map.getLayer("polity-hover")) {
        map.setFilter("polity-hover", ["==", ["get", "__group"], NO_MATCH]);
        map.setFilter("people-hover", ["==", ["get", "N"], NO_MATCH]);
      }
      if (store.get().compareYear === null) store.set({ hover: null });
    };
    map.on("mousemove", (ev) => {
      if (!map.getLayer("polity-fill")) return;
      const site = siteUnder(map, ev.point);
      const f = site ? null : stateUnder(map, ev.point);
      if (!f) {
        const people = site ? undefined : peoplesUnder(map, ev.point)[0];
        const key = site ? `site:${site.lng},${site.lat}` : people ? `people:${people.name}` : "";
        if (!key) { if (hoverGroup) unhover(); return; }
        if (key !== hoverGroup) {
          hoverGroup = key;
          map.getCanvas().style.cursor = "pointer";
          map.setFilter("polity-hover", ["==", ["get", "__group"], NO_MATCH]);
          map.setFilter("people-hover", ["==", ["get", "N"], people?.name ?? NO_MATCH]);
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
        if (map.getLayer("polity-hover")) {
          map.setFilter("polity-hover", ["==", ["get", "__group"], group || NO_MATCH]);
          map.setFilter("people-hover", ["==", ["get", "N"], NO_MATCH]);
        }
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
    let lastTheme = s.theme;
    let lastLayers = s.layers;
    let lastSelection = s.selection;

    /**
     * Swap the borders to the snapshot nearest this year.
     *
     * Every await here is a chance for the answer to arrive out of order, and
     * it did. Scrubbing 1815 -> 1790 -> 1815 started a fetch for 1800 that
     * landed after the one for 1815, so the map drew 1800 while the readout,
     * the panel headers and the before-and-after rows all said 1815. The atlas
     * was stating a year it was not showing, which is the one failure that
     * makes every other fact on screen unsafe: the Sikh Empire appeared under a
     * header reading "As drawn in 1815 CE" beside a note saying it is mapped
     * only in 1800.
     *
     * Two rules fix it. A sequence token taken before the first await, so a
     * superseded load cannot write anything. And shownSnapshot moves only once
     * the geometry is actually on the map, so it always names what is drawn —
     * previously it was set on intent, which let the early-return path keep
     * re-asserting a year whose data had been overwritten.
     */
    const painter = new BorderPainter(map);
    const ground = new GroundPainter(map);
    const showLayers = (on: typeof s.layers) => {
      for (const [k, ids] of Object.entries(LAYER_IDS)) for (const id of ids) {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on[k as keyof typeof LAYER_IDS] ? "visible" : "none");
      }
    };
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
      const manifest = await loadManifest();
      if (seq !== loadSeq) return;
      const snap = nearestSnapshot(manifest, year);
      if (snap.year === shownSnapshot.current) {
        store.set({ snapshotYear: snap.year, loadingMap: false });
        return;
      }
      const drawn = await loadSnapshot(snap.file);
      const { polities } = drawn;
      if (seq !== loadSeq) return;
      shownSnapshot.current = snap.year;
      painter.show(snap.file, drawn);
      overlay.setPolities(polities);
      store.set({ snapshotYear: snap.year, polities, loadingMap: false });
    };

    let lastAttempt = s.attempt;
    let lastCover = "";
    const unsub = store.subscribe(() => {
      const st = store.get();
      const cover = `${st.selection?.kind}|${st.story?.id}|${st.year}|${st.playing}|${st.menu}`;
      if (cover !== lastCover) { lastCover = cover; overlay.refresh(); }
      if (st.attempt !== lastAttempt) { lastAttempt = st.attempt; void applyYear(st.year); }
      if (st.year !== lastYear) { lastYear = st.year; void applyYear(st.year); }
      if (st.layers !== lastLayers) {
        lastLayers = st.layers;
        overlay.setLayers(st.layers);
        showLayers(st.layers);
      }
      if (st.selection !== lastSelection) {
        lastSelection = st.selection;
        const sel = st.selection;
        if (map.getLayer("polity-selected")) {
          const g = sel && sel.kind === "polity" ? sel.group : NO_MATCH;
          map.setFilter("polity-selected", ["==", ["get", "__group"], g]);
          map.setFilter("people-selected", ["==", ["get", "N"], sel?.kind === "people" ? sel.people.name : NO_MATCH]);
        }
        overlay.setPin(sel?.kind === "place" ? sel : null);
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
      if (st.theme !== lastTheme) {
        lastTheme = st.theme;
        currentTheme.current = st.theme;
        map.setStyle(baseStyle(st.theme));
        map.once("styledata", () => {
          shownSnapshot.current = null;
          showLayers(store.get().layers);
          void applyYear(store.get().year);
        });
      }
    });

    map.on("load", () => {
      overlay.setEntities(store.get().entities);
      void applyYear(store.get().year);
    });

    return () => {
      unsub();
      overlay.destroy();
      map.remove();
      mapRef.current = null;
      mapController.map = null;
      mapController.overlay = null;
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
