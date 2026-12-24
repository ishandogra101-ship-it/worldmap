export type GL = WebGL2RenderingContext;

function part(gl: GL, type: number, text: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, text);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

/** A program that remembers where its uniforms are. */
export class Program {
  readonly p: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: GL, v: string, f: string, inputs: string[] = []) {
    this.p = gl.createProgram()!;
    gl.attachShader(this.p, part(gl, gl.VERTEX_SHADER, v));
    gl.attachShader(this.p, part(gl, gl.FRAGMENT_SHADER, f));
    inputs.forEach((n, i) => gl.bindAttribLocation(this.p, i, n));
    gl.linkProgram(this.p);
    if (!gl.getProgramParameter(this.p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(this.p) ?? "program");
  }
  u(name: string): WebGLUniformLocation | null {
    let l = this.at.get(name);
    if (l === undefined) this.at.set(name, (l = this.gl.getUniformLocation(this.p, name)));
    return l;
  }
}

/** Every texture is made on this unit, so that none of the map's own is disturbed. */
export const SPARE = 15;

export function sized(gl: GL, format: number, w: number, h: number, smooth: boolean): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + SPARE);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
  wrap(gl, gl.TEXTURE_2D, smooth ? gl.LINEAR : gl.NEAREST);
  return t;
}

export function wrap(gl: GL, kind: number, filter: number, small = filter): void {
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, small);
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/** Runs `draw` with the picture's bytes taken as they are, and puts the map's own settings back. */
export function plain(gl: GL, draw: () => void): void {
  const was = [gl.UNPACK_ALIGNMENT, gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_COLORSPACE_CONVERSION_WEBGL].map((k) => [k, gl.getParameter(k)] as const);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  draw();
  for (const [k, v] of was) gl.pixelStorei(k, v);
}

export const picture = async (b: Blob, more: ImageBitmapOptions = {}) => createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none", ...more });
