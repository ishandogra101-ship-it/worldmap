import type { Cut } from "./cut";
import { BANK_F, BANK_V, IDS_F, IDS_V, LINE_F, LINE_V, WATER_F, WATER_V } from "./shaders";
import { Program, sized, type GL } from "./gl";

/** A piece of the world in degrees: west, south, width, height. West may lie beyond 180. */
export type Box = [number, number, number, number];
export const WORLD: Box = [-180, -90, 360, 180];
/** One unit, a pixel of a world 4096 wide, in degrees. */
export const UNIT = 360 / 4096;
/** A rough border is looked for this far away, in units. */
const FAR = 6.4;

interface Held { v: WebGLVertexArrayObject; l: WebGLVertexArrayObject; n: number; m: number; bufs: WebGLBuffer[] }

/**
 * Draws the true borders of one year into flat pictures of the part of the
 * world on screen. The globe reads those, so a border stays one clean line
 * however close you come.
 */
export class Exact {
  readonly tex: { ids: WebGLTexture | null; edges: WebGLTexture | null; water: WebGLTexture | null; glow: WebGLTexture } ;
  box: Box = WORLD;
  /** the size of the pictures */
  w = 0; h = 0;
  reach: [number, number] = [1, 1];
  private p: { ids: Program; line: Program; water: Program; bank: Program };
  private f: { ids: WebGLFramebuffer; edges: WebGLFramebuffer; water: WebGLFramebuffer; glow: WebGLFramebuffer };
  private parts: { states?: Held; peoples?: Held; coast?: Held; lakes?: Held } = {};

  constructor(private gl: GL) {
    this.p = { ids: new Program(gl, IDS_V, IDS_F, ["a"]), line: new Program(gl, LINE_V, LINE_F, ["a", "kind"]), water: new Program(gl, WATER_V, WATER_F, ["a"]), bank: new Program(gl, BANK_V, BANK_F, ["a", "span"]) };
    const f = () => gl.createFramebuffer()!;
    this.f = { ids: f(), edges: f(), water: f(), glow: f() };
    this.tex = { ids: null, edges: null, water: null, glow: sized(gl, gl.R8, 1024, 512, true) };
    this.into(this.f.glow, this.tex.glow);
  }

  private into(f: WebGLFramebuffer, t: WebGLTexture): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, f);
    this.gl.framebufferTexture2D(this.gl.FRAMEBUFFER, this.gl.COLOR_ATTACHMENT0, this.gl.TEXTURE_2D, t, 0);
  }

  /** `wide` is how many numbers a corner has, `span` how many a line piece has beside its two ends. */
  private hold(cut: Cut, wide: number, span: number): Held {
    const gl = this.gl, bufs = [gl.createBuffer()!, gl.createBuffer()!, gl.createBuffer()!];
    const v = gl.createVertexArray()!, l = gl.createVertexArray()!;
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufs[0]); gl.bufferData(gl.ARRAY_BUFFER, cut.v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, wide, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cut.i, gl.STATIC_DRAW);
    gl.bindVertexArray(l);
    const step = (4 + span) * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, bufs[2]); gl.bufferData(gl.ARRAY_BUFFER, cut.s, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, step, 0); gl.vertexAttribDivisor(0, 1);
    if (span) { gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, span, gl.FLOAT, false, step, 16); gl.vertexAttribDivisor(1, 1); }
    gl.bindVertexArray(null);
    return { v, l, n: cut.i.length, m: cut.s.length / (4 + span), bufs };
  }

  set(part: "states" | "peoples" | "coast" | "lakes", cut: Cut | null): void {
    const old = this.parts[part];
    if (old) { old.bufs.forEach((b) => this.gl.deleteBuffer(b)); this.gl.deleteVertexArray(old.v); this.gl.deleteVertexArray(old.l); }
    this.parts[part] = cut ? this.hold(cut, part === "lakes" ? 4 : 3, part === "lakes" ? 2 : part === "coast" ? 0 : 1) : undefined;
  }

  /** Land that lies across the date line is drawn a second time, a whole turn away. */
  private turns(p: Program, box: Box, draw: () => void): void {
    this.gl.uniform4f(p.u("box"), ...box);
    for (const t of [-360, 0, 360]) if (180 + t > box[0] && -180 + t < box[0] + box[2]) { this.gl.uniform1f(p.u("turn"), t); draw(); }
  }
  private fill(p: Program, box: Box, q: Held | undefined): void {
    if (!q?.n) return;
    this.gl.bindVertexArray(q.v);
    this.turns(p, box, () => this.gl.drawElements(this.gl.TRIANGLES, q.n, this.gl.UNSIGNED_INT, 0));
  }
  private stroke(p: Program, box: Box, q: Held | undefined): void {
    if (!q?.m) return;
    this.gl.bindVertexArray(q.l);
    this.turns(p, box, () => this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, q.m));
  }

  /** The soft light along the borders, for the whole world at once. Once a year is enough. */
  drawGlow(): void {
    const gl = this.gl, p = this.p.line;
    this.begin(this.f.glow, 1024, 512, 1);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MIN);
    gl.useProgram(p.p);
    gl.uniform2f(p.u("reach"), 32, 32); gl.uniform1f(p.u("unit"), UNIT); gl.uniform1f(p.u("all"), 1);
    this.stroke(p, WORLD, this.parts.states);
  }

  draw(box: Box, w: number, h: number, year: number): void {
    const gl = this.gl;
    if (w !== this.w || h !== this.h) {
      for (const k of ["ids", "edges", "water"] as const) {
        gl.deleteTexture(this.tex[k]);
        this.tex[k] = sized(gl, gl.RGBA8, w, h, k !== "ids");
        this.into(this.f[k], this.tex[k]!);
      }
      this.w = w; this.h = h;
    }
    this.box = box;
    const texel = box[3] / h / UNIT;
    this.reach = [texel * 10, Math.max(texel * 10, FAR)];

    this.begin(this.f.ids, w, h, 0);
    gl.useProgram(this.p.ids.p);
    gl.colorMask(false, true, true, false);
    gl.uniform1f(this.p.ids.u("folk"), 1);
    this.fill(this.p.ids, box, this.parts.peoples);
    gl.colorMask(true, false, false, false);
    gl.uniform1f(this.p.ids.u("folk"), 0);
    this.fill(this.p.ids, box, this.parts.states);
    gl.colorMask(true, true, true, true);

    this.begin(this.f.edges, w, h, 1);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MIN);
    gl.useProgram(this.p.line.p);
    gl.uniform2f(this.p.line.u("reach"), ...this.reach); gl.uniform1f(this.p.line.u("unit"), UNIT); gl.uniform1f(this.p.line.u("all"), 0);
    this.stroke(this.p.line, box, this.parts.states);
    this.stroke(this.p.line, box, this.parts.peoples);
    this.drawWater(year);
  }

  drawWater(year: number): void {
    const gl = this.gl, { water, bank } = this.p;
    if (!this.w) return;
    this.begin(this.f.water, this.w, this.h, 0);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX);
    gl.useProgram(water.p);
    gl.uniform1f(water.u("year"), year); gl.uniform1f(water.u("sea"), 1);
    this.fill(water, this.box, this.parts.coast);
    gl.uniform1f(water.u("sea"), 0);
    this.fill(water, this.box, this.parts.lakes);
    gl.useProgram(bank.p);
    gl.uniform1f(bank.u("year"), year);
    // the photograph shows a little more water than the outline does
    gl.uniform1f(bank.u("wide"), Math.max(0.03, (this.box[3] / this.h) * 2));
    this.stroke(bank, this.box, this.parts.lakes);
  }

  private begin(f: WebGLFramebuffer, w: number, h: number, value: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.viewport(0, 0, w, h);
    for (const c of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.BLEND, gl.SCISSOR_TEST]) gl.disable(c);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.colorMask(true, true, true, true);
    gl.clearColor(value, value, value, value);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  destroy(): void {
    for (const k of Object.keys(this.parts) as (keyof typeof this.parts)[]) this.set(k, null);
    for (const t of Object.values(this.tex)) this.gl.deleteTexture(t);
    for (const f of Object.values(this.f)) this.gl.deleteFramebuffer(f);
  }
}
