import { asset } from "../util";
import { getJson, keep } from "./fetch";

/** Portrait file -> the square around the face: left, top and side, in thousandths of the width. */
let faces: Record<string, [number, number, number]> = {};
export const loadFaces = keep(async () => { faces = await getJson<typeof faces>("portraits/faces.json"); });

/**
 * A portrait that fills a square box with the face in the middle.
 *
 * `least` is the smallest part of the picture to show. The files are small, so
 * a big box must not zoom in as far as a map marker does.
 */
export function portrait(file: string, least = 0): { src: string; style: Partial<CSSStyleDeclaration> } {
  const src = /^https?:/.test(file) ? file : asset(file);
  const f = faces[file.split("/").pop() ?? ""];
  if (!f) return { src, style: { width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 12%" } };
  const [l, t, s] = f;
  const side = Math.min(1000, Math.max(s, least));
  // grow round the same middle, without going past the edges at the left, right or top
  const left = Math.min(Math.max(l - (side - s) / 2, 0), 1000 - side);
  const top = Math.max(t - (side - s) / 2, 0);
  return {
    src,
    style: { position: "absolute", width: `${(1000 / side) * 100}%`, height: "auto", maxWidth: "none", left: `${(-left / side) * 100}%`, top: `${(-top / side) * 100}%` },
  };
}
