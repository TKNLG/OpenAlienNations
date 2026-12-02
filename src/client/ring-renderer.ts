// Draws the selection rings (Enhanced Edition comfort option, docs/rendering/objects.md 7.3) as
// ground decals: one pass after the terrain and the border stones, before every object. Each ring
// is an analytic ellipse (constant line width at every zoom, anti-aliased), a nation-coloured line
// with a darker rim of the same hue on both sides.

import { compileProgram, uniforms } from './gl.ts';

/** one ring: centre relative to the view centre and semi-axes, zoom-1 px; colour 0..1; k = brightness (fog) */
export interface RingDraw { x: number; y: number; rx: number; ry: number; rgb: readonly [number, number, number]; k: number }

const VS = `#version 300 es
in vec2 a_pos; in vec2 a_local; in vec2 a_axes; in vec4 a_col;
uniform vec2 u_scale;
out vec2 v_local; out vec2 v_axes; out vec4 v_col;
void main() { gl_Position = vec4(a_pos * u_scale, 0.0, 1.0); v_local = a_local; v_axes = a_axes; v_col = a_col; }`;

// distance to the ellipse to first order, F / |grad F| with F = (x/a)^2 + (y/b)^2 - 1, in device px
const FS = `#version 300 es
precision highp float;
uniform float u_core; uniform float u_rim;
in vec2 v_local; in vec2 v_axes; in vec4 v_col; out vec4 o;
void main() {
  vec2 q = v_local / v_axes;
  float f = dot(q, q) - 1.0;
  vec2 g = 2.0 * v_local / (v_axes * v_axes);
  float d = abs(f) / max(length(g), 1e-4);
  float core = clamp(u_core * 0.5 + 0.5 - d, 0.0, 1.0) * 0.95;
  float rim = clamp(u_core * 0.5 + u_rim + 0.5 - d, 0.0, 1.0) * 0.6;
  vec3 dark = v_col.rgb * 0.22;
  float a = core + rim * (1.0 - core);
  o = vec4((v_col.rgb * core + dark * rim * (1.0 - core)) * v_col.a, a);
}`;

const FLOATS = 10;   // pos 2, local 2, axes 2, colour 4

export class RingRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation>;
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private data = new Float32Array(6 * FLOATS * 64);

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.prog = compileProgram(gl, VS, FS);
    this.u = uniforms(gl, this.prog, ['u_scale', 'u_core', 'u_rim']);
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const at = (name: string, n: number, off: number) => {
      const l = gl.getAttribLocation(this.prog, name);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, FLOATS * 4, off * 4);
    };
    at('a_pos', 2, 0); at('a_local', 2, 2); at('a_axes', 2, 4); at('a_col', 4, 6);
    gl.bindVertexArray(null);
  }

  /** draw rings (positions as SpriteBatch: zoom-1 px relative to the view centre); widths in device px */
  draw(list: RingDraw[], zoom: number, viewW: number, viewH: number, core: number, rim: number): void {
    if (!list.length) return;
    const gl = this.gl, per = 6 * FLOATS;
    if (this.data.length < list.length * per) this.data = new Float32Array(list.length * per * 2);
    const d = this.data;
    const pad = (core / 2 + rim + 2) / zoom;   // quad margin around the ellipse, zoom-1 px
    let o = 0;
    for (const r of list) {
      const ax = r.rx * zoom, ay = r.ry * zoom;   // device px
      const w = r.rx + pad, h = r.ry + pad;
      const corner = (sx: number, sy: number) => {
        d[o] = r.x + sx * w; d[o + 1] = r.y + sy * h;
        d[o + 2] = sx * w * zoom; d[o + 3] = sy * h * zoom;
        d[o + 4] = ax; d[o + 5] = ay;
        d[o + 6] = r.rgb[0]; d[o + 7] = r.rgb[1]; d[o + 8] = r.rgb[2]; d[o + 9] = r.k;
        o += FLOATS;
      };
      corner(-1, -1); corner(1, -1); corner(1, 1);
      corner(-1, -1); corner(1, 1); corner(-1, 1);
    }
    gl.useProgram(this.prog);
    gl.uniform2f(this.u.u_scale, (2 * zoom) / viewW, (-2 * zoom) / viewH);
    gl.uniform1f(this.u.u_core, core);
    gl.uniform1f(this.u.u_rim, rim);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // premultiplied
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, o), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, list.length * 6);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
