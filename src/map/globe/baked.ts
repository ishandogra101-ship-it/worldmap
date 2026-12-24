import { getJson, keep } from "../../data/fetch";
import { asset } from "../../util";
import { loadColours, slotOf } from "../palette";
import { picture, plain, SPARE, wrap, type GL } from "./gl";

/** The prepared years (scripts/app/years.py), from which every moment between them is mixed while time moves. */
export interface Years { years: number[]; names: string[]; who: number[][] }
export const loadYears = keep(() => getJson<Years>("data/look/years.json"));

interface Pictures { years: Years; near: ImageBitmap[]; who: ImageBitmap[]; soft: ImageBitmap[]; sat: ImageBitmap; satNow: ImageBitmap; land: ImageBitmap }

const PACKS = [0, 1, 2, 3];
/** A phone short of memory takes the same maps at two thirds of the size. */
const small = () => window.innerWidth <= 760 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4;

async function bytes(path: string, came: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  for (let n = 1; ; n++) {
    let got = 0;
    try {
      const r = await fetch(asset(path));
      if (!r.ok || !r.body) throw new Error(`${path}: ${r.status}`);
      const parts: Uint8Array<ArrayBuffer>[] = [], read = r.body.getReader();
      for (;;) {
        const { done, value } = await read.read();
        if (done) break;
        parts.push(value); got += value.length; came(value.length);
      }
      const all = new Uint8Array(got);
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      return all;
    } catch (e) {
      came(-got);
      if (n >= 3) throw e;
      await new Promise((f) => window.setTimeout(f, 500 * n * n));
    }
  }
}

/** What the loading line stands for, in bytes. */
const WHOLE = 4_700_000;

/** All that the globe needs before it is first shown. `told` hears how far it has come, from 0 to 1. */
export async function loadPictures(told: (part: number) => void): Promise<Pictures> {
  let got = 0;
  const came = (n: number) => { got += n; told(Math.min(0.96, got / WHOLE)); };
  const img = async (path: string) => picture(new Blob([await bytes(path, came)]));
  const size = small() ? { resizeWidth: 704, resizeHeight: 352 } : null;
  const near: ImageBitmap[] = [], who: ImageBitmap[] = [], soft: ImageBitmap[] = [];
  const pack = async (n: number) => {
    const b = await bytes(`data/look/years-${n}.bin`, came), long = new DataView(b.buffer).getUint32(0, true);
    const list = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + long))) as [number, number, number, number][];
    let at = 4 + long;
    const jobs: Promise<unknown>[] = [];
    for (const [k, ...sizes] of list) for (const [j, len] of sizes.entries()) {
      const blob = new Blob([b.subarray(at, at + len)]), to = [near, who, soft][j];
      at += len;
      jobs.push(picture(blob, size && j < 2 ? { ...size, resizeQuality: j ? "pixelated" : "high" } : {}).then((p) => { to[k] = p; }));
    }
    await Promise.all(jobs);
  };
  const [years, sat, satNow, land] = await Promise.all([loadYears(), img("data/look/sat.jpg"), img("data/look/sat-now.jpg"), img("data/look/land.webp"), loadColours().catch(() => {}), ...PACKS.map(pack)]);
  return { years, near, who, soft, sat, satNow, land };
}

export const loadAtlas = keep(async () => picture(new Blob([await bytes("data/look/atlas.jpg", () => {})])));

export function photo(gl: GL, b: ImageBitmap): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + SPARE);
  gl.bindTexture(gl.TEXTURE_2D, t);
  plain(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, b));
  gl.generateMipmap(gl.TEXTURE_2D);
  wrap(gl, gl.TEXTURE_2D, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
  const x = gl.getExtension("EXT_texture_filter_anisotropic");
  if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return t;
}

export function mask(gl: GL, b: ImageBitmap): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + SPARE);
  gl.bindTexture(gl.TEXTURE_2D, t);
  plain(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, b));
  wrap(gl, gl.TEXTURE_2D, gl.LINEAR);
  return t;
}

/** A pile of pictures of one size, one for each prepared year. */
export function pile(gl: GL, list: ImageBitmap[], two: boolean, smooth: boolean): WebGLTexture {
  const t = gl.createTexture()!, b = list[0];
  gl.activeTexture(gl.TEXTURE0 + SPARE);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, two ? gl.RG8 : gl.R8, b.width, b.height, list.length);
  plain(gl, () => list.forEach((p, k) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, p.width, p.height, 1, two ? gl.RG : gl.RED, gl.UNSIGNED_BYTE, p)));
  wrap(gl, gl.TEXTURE_2D_ARRAY, smooth ? gl.LINEAR : gl.NEAREST);
  return t;
}

/** Which of the ten colours each number stands for, year by year, and which state it is. The last row is for the true year. */
export function palette(gl: GL, y: Years | null): { tex: WebGLTexture; rows: number } {
  const rows = (y?.who.length ?? 0) + 1, a = new Uint8Array(1024 * rows);
  y?.who.forEach((ids, k) => ids.forEach((n, i) => a.set([slotOf(y.names[n]), (n + 1) >> 8, (n + 1) & 255, 255], (k * 256 + i + 1) * 4)));
  const tex = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + SPARE);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  plain(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, a));
  wrap(gl, gl.TEXTURE_2D, gl.NEAREST);
  return { tex, rows };
}

export function trueRow(gl: GL, p: { tex: WebGLTexture; rows: number }, names: string[]): void {
  const a = new Uint8Array(1024);
  names.slice(0, 255).forEach((n, i) => a.set([slotOf(n), 0, 0, 255], (i + 1) * 4));
  gl.activeTexture(gl.TEXTURE0 + SPARE);
  gl.bindTexture(gl.TEXTURE_2D, p.tex);
  plain(gl, () => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, p.rows - 1, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, a));
}
