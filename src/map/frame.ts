import maplibregl, { type Map as GLMap, type PaddingOptions, type PointLike } from "maplibre-gl";

/** Panels that push the globe aside. What is only laid over its edge does not. */
const PUSHES = ".sheet, .story, .game, .here";
const rad = Math.PI / 180;

interface Room { l: number; t: number; r: number; b: number }

/** The part of the screen that nothing covers. */
function room(): Room {
  const W = window.innerWidth, H = window.innerHeight;
  const bar = document.querySelector(".top__name")?.getBoundingClientRect(), line = document.querySelector(".timeline")?.getBoundingClientRect();
  const o: Room = { l: 0, t: bar ? bar.bottom + 10 : 0, r: W, b: line ? line.top : H };
  for (const el of document.querySelectorAll(PUSHES)) {
    const q = el.getBoundingClientRect();
    if (!q.width || !q.height) continue;
    if (q.width > W * 0.7) { if (q.top > H * 0.3) o.b = Math.min(o.b, q.top); }
    else if (q.left + q.width / 2 > W / 2) o.r = Math.min(o.r, q.left);
    else o.l = Math.max(o.l, q.right);
  }
  // on a phone held upright the opening words cover the lower half of the map
  const words = document.querySelector(".opening")?.getBoundingClientRect();
  if (words && words.width > W * 0.7 && words.top > H * 0.25) o.b = Math.min(o.b, words.top);
  if (o.b - o.t < 120) o.t = 0;
  return o;
}

/** Padding, not an offset: the globe then also spins round its own middle when it is dragged. */
export function padding(): PaddingOptions {
  const o = room();
  return { left: o.l, right: window.innerWidth - o.r, top: o.t, bottom: window.innerHeight - o.b };
}

/** The zoom at which the whole globe just fits the free part of the screen. */
export function homeZoom(lat: number): number {
  const o = room(), across = Math.min((o.r - o.l) * 0.95, (o.b - o.t) * 0.97);
  return Math.log2((Math.max(across, 180) * Math.PI) / 512 / Math.cos(lat * rad));
}

/** Whether a place faces the reader, and is not so near the edge of the globe that its name would hang in the sky. */
export function facing(map: GLMap, lng: number, lat: number, least = 0.42): boolean {
  const c = map.getCenter();
  const cos = Math.sin(lat * rad) * Math.sin(c.lat * rad) + Math.cos(lat * rad) * Math.cos(c.lat * rad) * Math.cos((lng - c.lng) * rad);
  return cos > least && !map.transform.isLocationOccluded(new maplibregl.LngLat(lng, lat));
}

/** Whether a spot on the screen is on the globe, and not in the sky beside it. */
export function onGlobe(map: GLMap, point: PointLike): boolean {
  const p = maplibregl.Point.convert(point as [number, number]), q = map.project(map.unproject(p));
  return Math.hypot(p.x - q.x, p.y - q.y) < 2;
}
