import { store } from "../app/store";
import { useEffect } from "react";
import maplibregl from "maplibre-gl";
import type { Feature } from "geojson";
import { mapController } from "../map/HistoricalMap";
import type { Life } from "./lives";

type At = [number, number];

/** The shortest way over the globe between two places, as a line. */
function way(a: At, b: At, upTo = 1): At[] {
  const rad = Math.PI / 180, v = ([x, y]: At) => [Math.cos(y * rad) * Math.cos(x * rad), Math.cos(y * rad) * Math.sin(x * rad), Math.sin(y * rad)];
  const p = v(a), q = v(b), d = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (d < 0.001) return [a, b];
  const n = 60, out: At[] = [];
  let last = a[0];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * upTo, s = Math.sin((1 - t) * d) / Math.sin(d), e = Math.sin(t * d) / Math.sin(d);
    const [x, y, z] = p.map((m, k) => m * s + q[k] * e);
    let lng = Math.atan2(y, x) / rad;
    while (lng - last > 180) lng -= 360;
    while (lng - last < -180) lng += 360;
    last = lng;
    out.push([lng, Math.atan2(z, Math.hypot(x, y)) / rad]);
  }
  return out;
}

function el(cls: string, html = ""): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  e.innerHTML = html;
  return e;
}

/** What the round puts on the globe: the light, the person shown, each guess and the way from it to the light. */
export default function Marks({ light, shown, guesses, over }: { light: At; shown: { at: At; name: string; face: string; focus: string }; guesses: Life[]; over: boolean }) {
  useEffect(() => {
    const map = mapController.map;
    if (!map) return;
    const pins: maplibregl.Marker[] = [];
    const pin = (e: HTMLElement, at: At, anchor: "center" | "top" = "center") => pins.push(new maplibregl.Marker({ element: e, anchor, opacityWhenCovered: "0" }).setLngLat(at).addTo(map));
    const star = el(`light ${over ? "light--found" : ""}`, "<i></i>");
    star.setAttribute("aria-label", "The light: where the stranger was born");
    pin(star, light);
    if (over) pin(el("light light--found light--two", "<i></i>"), shown.at);
    else {
      const f = el("skyface"), im = document.createElement("img"), box = el("skyface__in");
      im.src = shown.face; im.alt = shown.name; im.style.objectPosition = shown.focus;
      box.append(im);
      f.append(box);
      pin(f, shown.at);
    }
    if (!over) guesses.forEach((g, i) => pin(el("skyguess", String(i + 1)), [g.lng, g.lat]));

    let frame = 0, gone = false;
    const lines = (upTo: number): Feature[] => (over ? [{ a: shown.at, i: -1 }] : guesses.map((g, i) => ({ a: [g.lng, g.lat] as At, i })))
      .map(({ a, i }) => ({ type: "Feature", properties: { last: over || i === guesses.length - 1 ? 1 : 0 }, geometry: { type: "LineString", coordinates: way(a, light, over || i === guesses.length - 1 ? upTo : 1) } }));
    const draw = () => {
      if (gone) return;
      if (!map.isStyleLoaded() && !map.getLayer("sites")) { map.once("style.load", draw); return; }
      if (!map.getSource("sky-way")) {
        map.addSource("sky-way", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "sky-way", type: "line", source: "sky-way", layout: { "line-cap": "round" }, paint: { "line-color": store.get().atlas ? "#18222c" : "#ffffff", "line-width": ["case", ["==", ["get", "last"], 1], 3, 1.5], "line-opacity": ["case", ["==", ["get", "last"], 1], 0.95, 0.4], "line-dasharray": [0.2, 2.2] } });
      }
      const src = map.getSource("sky-way") as maplibregl.GeoJSONSource, quiet = window.matchMedia("(prefers-reduced-motion: reduce)").matches, since = performance.now(), wait = over ? 900 : 150, long = over ? 1500 : 900;
      const step = () => {
        if (gone) return;
        const t = quiet ? 1 : Math.min(1, Math.max(0, (performance.now() - since - wait) / long)), eased = 1 - (1 - t) ** 3;
        src.setData({ type: "FeatureCollection", features: lines(Math.max(0.001, eased)) });
        if (t < 1) frame = window.setTimeout(step, 40);
      };
      step();
    };
    draw();
    return () => {
      gone = true;
      window.clearTimeout(frame);
      pins.forEach((p) => p.remove());
      (map.getSource("sky-way") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [] });
    };
  }, [guesses, over, light[0], light[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
