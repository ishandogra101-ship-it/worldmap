import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import { onGlobe } from "../map/frame";
import { pickAt } from "../map/pick";
import { baseStyle, showAge, showChosen, stateUnder } from "../map/mapStyle";
import { BorderPainter } from "../map/draw";
import { GroundPainter, heavyGroundIfNeeded, peoplesUnder } from "../map/ground";
import { loadSnapshot } from "../map/borders";
import { OverlayEngine } from "../map/overlay";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { mapController } from "../map/HistoricalMap";
import { store, useAtlas, select } from "../app/store";
import { Icon } from "../design/icons";
import { formatYear } from "../util";

/** Keeps a little of each side visible however far the seam is dragged. */
const MIN_SPLIT = 0.06;
const MAX_SPLIT = 0.94;

interface Held { name: string; group: string; color: string }

function polityAt(m: maplibregl.Map, lngLat: maplibregl.LngLat): Held | null {
  if (!m.getLayer("polity-fill")) return null;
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
  const leftTagRef = useRef<HTMLDivElement | null>(null);
  const rightTagRef = useRef<HTMLDivElement | null>(null);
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
      style: baseStyle(store.get().compareYear ?? store.get().year),
      center: a.getCenter(),
      zoom: a.getZoom(),
      minZoom: 0,
      renderWorldCopies: false,
      maxZoom: 9,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      attributionControl: false,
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
      if (!map.getSource("borders") || !map.isSourceLoaded("borders") || host.style.opacity !== "1") return;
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
      if (leftTagRef.current) leftTagRef.current.style.right = `${w - px + 12}px`;
      if (rightTagRef.current) rightTagRef.current.style.left = `${px + 12}px`;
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
    const painter = new BorderPainter(map);
    heavyGroundIfNeeded(map);
    const ground = new GroundPainter(map);
    let asked = 0;
    const applyYear = async (year: number) => {
      const mine = ++asked;
      overlay.setYear(year);
      showAge(map, year);
      void ground.show(year);
      const manifest = await loadManifest();
      const snap = nearestSnapshot(manifest, year);
      if (snap.year === shown.current) return;
      const drawn = await loadSnapshot(snap.file);
      if (mine !== asked || !painter.show(snap.file, drawn)) return;
      shown.current = snap.year;
      overlay.setPolities(drawn.polities);
      // the first time, wait for the borders: bare land would look like a year with nobody in it
      const since = performance.now();
      const reveal = () => {
        if (map.isSourceLoaded("borders") || performance.now() - since > 4000) { host.style.opacity = "1"; return; }
        window.setTimeout(reveal, 60);
      };
      reveal();
    };

    const light = () => {
      const x = store.get().selection;
      showChosen(map, { group: x?.kind === "polity" ? x.group : undefined, people: x?.kind === "people" ? x.people.name : undefined });
    };
    let lastChosen = store.get().selection;
    let lastCompare = store.get().compareYear;
    const unsub = store.subscribe(() => {
      const s = store.get();
      if (s.selection !== lastChosen) { lastChosen = s.selection; if (map.getLayer("polity-fill")) light(); }
      if (s.compareYear !== null && s.compareYear !== lastCompare) {
        lastCompare = s.compareYear;
        void applyYear(s.compareYear);
      }
    });

    map.on("load", () => {
      overlay.setEntities(store.get().entities);
      void applyYear(store.get().compareYear ?? store.get().year);
    });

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

  const year = useAtlas((s) => s.year);
  const compareYear = useAtlas((s) => s.compareYear);

  return (
    <>
      <div className="cmp" ref={hostRef} />
      <div className="cmp__tag cmp__tag--l" ref={leftTagRef}>
        <span className="cmp__tagYear tnum">{formatYear(year)}</span>
      </div>
      <div className="cmp__tag cmp__tag--r" ref={rightTagRef}>
        <span className="cmp__tagYear tnum">{formatYear(compareYear ?? year)}</span>
      </div>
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
