import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import { onGlobe } from "../map/frame";
import { pickAt } from "../map/pick";
import { baseStyle, dress } from "../map/mapStyle";
import { GlobeLayer } from "../map/globe/layer";
import { setStates, statesOf, stateUnder } from "../map/world";
import { bringInTerrain } from "../map/terrain";
import { GroundPainter, partFor, peoplesUnder } from "../map/ground";
import { loadSnapshot } from "../map/borders";
import { OverlayEngine } from "../map/overlay";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { mapController, pictures } from "../map/HistoricalMap";
import { store, useAtlas, select } from "../app/store";
import { Icon } from "../design/icons";
import { formatYear } from "../util";

/** Keeps a little of each side visible however far the seam is dragged. */
const MIN_SPLIT = 0.06;
const MAX_SPLIT = 0.94;

interface Held { name: string; group: string; color: string }

function polityAt(m: maplibregl.Map, lngLat: maplibregl.LngLat): Held | null {
  if (statesOf(m) === null) return null;
  const f = stateUnder(m, m.project(lngLat));
  if (!f) {
    const p = peoplesUnder(m, m.project(lngLat))[0];
    return p ? { name: p.name, group: p.name, color: p.color } : null;
  }
  const p = (f.properties || {}) as Record<string, string>;
  const group = String(p.__group || "");
  if (!group) return null;
  return { name: String(p.__name || p.NAME || group), group, color: String(p.__color || "") };
}

export default function Compare() {
  const on = useAtlas((s) => s.compareYear !== null);
  return on ? <Split /> : null;
}

function Split() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const seamRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<OverlayEngine | null>(null);
  const shown = useRef<number | null>(null);
  const split = useRef(0.5);

  // --- build the second map once, tear it down when compare closes ---
  useEffect(() => {
    const host = hostRef.current;
    const a = mapController.map;
    if (!host || !a) return;

    const map = new maplibregl.Map({
      container: host,
      style: baseStyle(),
      center: a.getCenter(),
      zoom: a.getZoom(),
      minZoom: 0,
      renderWorldCopies: false,
      maxZoom: 9,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      attributionControl: false,
      keyboard: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.setPadding(a.getPadding());

    const overlay = new OverlayEngine(map, {
      onSelectEntity: () => {},
      onSelectPolity: (p) => {
        select({
          kind: "polity", name: p.name, group: p.group, color: p.color,
          tier: p.tier, area: p.area, lng: p.lng, lat: p.lat,
          snapshotYear: shown.current ?? store.get().compareYear ?? store.get().year,
        });
      },
      onSelectPeople: (p) => select({ kind: "people", people: p, others: [] }),
      onHover: () => {},
    });
    overlay.setLabelsOnly(true);
    overlayRef.current = overlay;
    mapController.overlay?.setLabelsOnly(true);

    // --- one camera, two renderings ---
    let syncing = false;
    const mirror = (from: maplibregl.Map, to: maplibregl.Map) => () => {
      if (syncing) return;
      syncing = true;
      to.jumpTo({ center: from.getCenter(), zoom: from.getZoom(), padding: from.getPadding() });
      syncing = false;
    };
    const aMoved = mirror(a, map);
    const bMoved = mirror(map, a);
    a.on("move", aMoved);
    map.on("move", bMoved);

    // --- the readout: what each year holds under the cursor, wherever it is ---
    const readout = (ev: maplibregl.MapMouseEvent) => {
      if (statesOf(map) === null || host.style.opacity !== "1") return;
      const left = polityAt(a, ev.lngLat);
      const right = polityAt(map, ev.lngLat);
      if (!left && !right) { store.set({ hover: null }); return; }
      const s = store.get();
      store.set({
        hover: {
          name: "",
          x: ev.originalEvent.clientX,
          y: ev.originalEvent.clientY,
          rows: [
            { when: formatYear(s.year), held: left },
            { when: formatYear(s.compareYear ?? s.year), held: right },
          ],
          changed: (left?.group || "") !== (right?.group || ""),
        },
      });
    };
    a.on("mousemove", readout);
    map.on("mousemove", readout);
    let clicks = 0;
    map.on("click", (ev) => {
      const click = ++clicks, s = store.get(), y = s.compareYear ?? s.year;
      if (!onGlobe(map, ev.point)) { select(null); return; }
      pickAt(map, ev, y, shown.current ?? y, () => click === clicks);
    });
    const leave = () => store.set({ hover: null });
    a.on("mouseout", leave);
    map.on("mouseout", leave);

    // --- the seam ---
    const applySplit = () => {
      const f = split.current;
      const w = host.clientWidth || window.innerWidth;
      const px = f * w;
      host.style.clipPath = `inset(0 0 0 ${(f * 100).toFixed(3)}%)`;
      if (seamRef.current) seamRef.current.style.left = `${px}px`;
      mapController.overlay?.setXRange(0, px);
      overlay.setXRange(px, w);
    };
    applySplit();
    const onResize = () => applySplit();
    window.addEventListener("resize", onResize);

    const seam = seamRef.current;
    let dragging = false;
    const move = (clientX: number) => {
      const w = host.clientWidth || window.innerWidth;
      split.current = Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, clientX / w));
      applySplit();
    };
    const down = (e: PointerEvent) => {
      dragging = true;
      seam?.setPointerCapture(e.pointerId);
      seam?.classList.add("is-dragging");
      move(e.clientX);
    };
    const drag = (e: PointerEvent) => { if (dragging) move(e.clientX); };
    const up = (e: PointerEvent) => {
      dragging = false;
      seam?.releasePointerCapture(e.pointerId);
      seam?.classList.remove("is-dragging");
    };
    const key = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 0.05 : 0.01;
      if (e.key === "ArrowLeft") { e.preventDefault(); move((split.current - step) * (host.clientWidth || window.innerWidth)); }
      if (e.key === "ArrowRight") { e.preventDefault(); move((split.current + step) * (host.clientWidth || window.innerWidth)); }
    };
    seam?.addEventListener("pointerdown", down);
    seam?.addEventListener("pointermove", drag);
    seam?.addEventListener("pointerup", up);
    seam?.addEventListener("pointercancel", up);
    seam?.addEventListener("keydown", key);

    // --- the right-hand year's borders ---
    const light = bringInTerrain(map);
    const ground = new GroundPainter(map);
    let globe: GlobeLayer | null = null;
    let asked = 0;
    const applyYear = async (year: number) => {
      const mine = ++asked;
      overlay.setYear(year);
      void ground.show(year);
      const [manifest, peoples] = await Promise.all([loadManifest(), partFor("peoples", year).catch(() => undefined)]);
      const snap = nearestSnapshot(manifest, year);
      if (mine !== asked) return;
      globe?.show({ year, file: snap.file, peoples: peoples && `data/${peoples}` });
      const { fc, polities } = await loadSnapshot(snap.file);
      if (mine !== asked) return;
      shown.current = snap.year;
      setStates(map, fc, year);
      overlay.setPolities(polities);
    };

    const choose = () => {
      const x = store.get().selection;
      globe?.choose({ group: x?.kind === "polity" ? x.group : undefined, people: x?.kind === "people" ? x.people.name : undefined });
    };
    let lastChosen = store.get().selection;
    let lastCompare = store.get().compareYear;
    let atlas = store.get().atlas;
    const unsub = store.subscribe(() => {
      const s = store.get();
      if (s.selection !== lastChosen) { lastChosen = s.selection; choose(); }
      if (s.atlas !== atlas) { atlas = s.atlas; globe?.wear(atlas); dress(map, atlas); light(atlas); }
      if (s.compareYear !== null && s.compareYear !== lastCompare) {
        lastCompare = s.compareYear;
        void applyYear(s.compareYear);
      }
    });

    const styled = new Promise<void>((done) => map.once("style.load", () => done()));
    void Promise.all([styled, pictures()]).then(([, p]) => {
      if (mapRef.current !== map) return;
      // the first time, wait for the borders: bare land would look like a year with nobody in it
      globe = new GlobeLayer(p, false, { shown: () => { host.style.opacity = "1"; overlay.look(); } });
      globe.failed = () => { host.style.opacity = "1"; };
      globe.wear(atlas); dress(map, atlas); light(atlas);
      map.addLayer(globe, map.getStyle().layers[0]?.id);
      choose();
      overlay.setEntities(store.get().entities);
      void applyYear(store.get().compareYear ?? store.get().year);
    }).catch(() => store.set({ fault: "borders" }));

    return () => {
      unsub();
      window.removeEventListener("resize", onResize);
      seam?.removeEventListener("pointerdown", down);
      seam?.removeEventListener("pointermove", drag);
      seam?.removeEventListener("pointerup", up);
      seam?.removeEventListener("pointercancel", up);
      seam?.removeEventListener("keydown", key);
      a.off("move", aMoved);
      a.off("mousemove", readout);
      a.off("mouseout", leave);
      overlay.destroy();
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      mapController.overlay?.setXRange(-Infinity, Infinity);
      mapController.overlay?.setLabelsOnly(false);
      store.set({ hover: null });
    };
  }, []);

  return (
    <>
      <div className="cmp" ref={hostRef} />
      <div
        className="cmp__seam"
        ref={seamRef}
        role="separator"
        tabIndex={0}
        aria-label="Drag to move the split between the two years"
        aria-orientation="vertical"
      >
        <span className="cmp__grip">
          <Icon name="compare" size={13} />
        </span>
      </div>
    </>
  );
}
