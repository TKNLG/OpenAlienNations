// Draws the unit silhouettes (Enhanced Edition comfort option, docs/rendering/objects.md 15) after
// the frame's objects, from the same atlas pages and composite pictures, with no picture of its
// own. Two passes over the depth and stencil buffers:
//   1. depth pass, colour off: every occluder, unit and other picture writes its depth (from its
//      draw rank) where its alpha is above the cut, and its role into the stencil where it is the
//      nearest so far; afterwards each pixel holds the role of its frontmost picture;
//   2. silhouette pass: each unit is drawn again in its nation colour where something is in front
//      of it (depth test GREATER) and that frontmost picture is an occluder (stencil = 1), without
//      writing depth. The stencil is raised on every pixel drawn, so overlapping hidden units do
//      not stack; drawn front to back, the frontmost hidden unit owns the pixel.
// Leaves depth and stencil test, blending off, colour mask on, depth and stencil mask on.

import { compileProgram, uniforms } from './gl.ts';
import { COMPOSITE_PAGE, type SpriteAtlas, type SpriteBatch } from './sprites.ts';
import { SIL_CUT, SIL_ALPHA, SilRole, planSilhouettes, type SilDraw } from './silhouettes.ts';

const VS = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in float a_depth;
layout(location = 3) in vec3 a_col;
uniform vec2 u_scale;
out vec2 v_uv; out vec3 v_col;
void main() { gl_Position = vec4(a_pos * u_scale, a_depth * 2.0 - 1.0, 1.0); v_uv = a_uv; v_col = a_col; }`;

const FS_DEPTH = `#version 300 es
precision mediump float;
uniform sampler2D u_tex; uniform float u_cut;
in vec2 v_uv; in vec3 v_col; out vec4 o;
void main() { if (texture(u_tex, v_uv).a <= u_cut) discard; o = vec4(0.0); }`;

// nation colour, shaded a little by the sprite's own brightness so the figure stays readable, with
// a darker rim of the same hue on the figure's outline (texels next to one below the cut), so the
// shape also reads on a roof or tree of a similar colour
const FS_SIL = `#version 300 es
precision highp float;
uniform sampler2D u_tex; uniform float u_cut; uniform float u_alpha;
in vec2 v_uv; in vec3 v_col; out vec4 o;
void main() {
  vec4 c = texture(u_tex, v_uv);
  if (c.a <= u_cut) discard;
  vec2 px = 1.0 / vec2(textureSize(u_tex, 0));
  float n = min(min(texture(u_tex, v_uv + vec2(px.x, 0.0)).a, texture(u_tex, v_uv - vec2(px.x, 0.0)).a),
                min(texture(u_tex, v_uv + vec2(0.0, px.y)).a, texture(u_tex, v_uv - vec2(0.0, px.y)).a));
  float l = dot(c.rgb / c.a, vec3(0.299, 0.587, 0.114));
  vec3 rgb = min(v_col * (0.7 + 0.5 * l), vec3(1.0));
  float a = u_alpha;
  if (n <= u_cut) { rgb = v_col * 0.3; a = min(1.0, u_alpha + 0.25); }
  o = vec4(rgb * a, a);
}`;

const FLOATS = 8;   // per vertex: pos 2, uv 2, depth 1, colour 3

function vert(d: Float32Array, o: number, x: number, y: number, u: number, v: number, p: SilDraw): void {
  d[o] = x; d[o + 1] = y; d[o + 2] = u; d[o + 3] = v; d[o + 4] = p.depth; d[o + 5] = p.rgb[0]; d[o + 6] = p.rgb[1]; d[o + 7] = p.rgb[2];
}

export class SilhouetteRenderer {
  private gl: WebGL2RenderingContext;
  private atlas: SpriteAtlas;
  private batch: SpriteBatch;
  private depthProg: WebGLProgram;
  private silProg: WebGLProgram;
  private ud: Record<string, WebGLUniformLocation>;
  private us: Record<string, WebGLUniformLocation>;
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private data = new Float32Array(6 * FLOATS * 1024);
  /** the context has the depth and stencil buffers the passes need (without a stencil buffer the
   *  stencil test would always pass and units would ghost through each other) */
  private usable: boolean;

  constructor(gl: WebGL2RenderingContext, atlas: SpriteAtlas, batch: SpriteBatch) {
    this.gl = gl;
    this.atlas = atlas;
    this.batch = batch;
    const attrs = gl.getContextAttributes();
    this.usable = !!attrs?.depth && !!attrs?.stencil;
    this.depthProg = compileProgram(gl, VS, FS_DEPTH);
    this.silProg = compileProgram(gl, VS, FS_SIL);
    this.ud = uniforms(gl, this.depthProg, ['u_scale', 'u_tex', 'u_cut']);
    this.us = uniforms(gl, this.silProg, ['u_scale', 'u_tex', 'u_cut', 'u_alpha']);
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const at = (loc: number, n: number, off: number) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, FLOATS * 4, off * 4); };
    at(0, 2, 0); at(1, 2, 2); at(2, 1, 4); at(3, 3, 5);
    gl.bindVertexArray(null);
  }

  /**
   * Draw the silhouettes of this frame's pictures (positions as SpriteBatch: zoom-1 px relative to
   * the view centre) over what is on screen. Does nothing when no unit can be hidden.
   */
  draw(list: readonly SilDraw[], zoom: number, viewW: number, viewH: number): void {
    if (!this.usable) return;
    const plan = planSilhouettes(list);
    if (!plan) return;
    const gl = this.gl;
    // one vertex buffer: occluders, units, others (each by page), then the hidden units front to back
    const sections = [plan.occluders, plan.units, plan.others, plan.hidden];
    const quads = sections.reduce((n, s) => n + s.length, 0);
    if (this.data.length < quads * 6 * FLOATS) this.data = new Float32Array(quads * 6 * FLOATS * 2);
    const d = this.data;
    const runs: { page: number; first: number; count: number }[][] = [];
    let q = 0;
    for (const s of sections) {
      const rs: { page: number; first: number; count: number }[] = [];
      for (const p of s) {
        const last = rs[rs.length - 1];
        if (last && last.page === p.page) last.count += 6; else rs.push({ page: p.page, first: q * 6, count: 6 });
        const x0 = p.x, y0 = p.y, x1 = p.x + p.r.w, y1 = p.y + p.r.h;
        const { u0, v0, u1, v1 } = p.r;
        const o = q * 6 * FLOATS;
        vert(d, o, x0, y0, u0, v0, p); vert(d, o + FLOATS, x1, y0, u1, v0, p); vert(d, o + 2 * FLOATS, x1, y1, u1, v1, p);
        vert(d, o + 3 * FLOATS, x0, y0, u0, v0, p); vert(d, o + 4 * FLOATS, x1, y1, u1, v1, p); vert(d, o + 5 * FLOATS, x0, y1, u0, v1, p);
        q++;
      }
      runs.push(rs);
    }
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, quads * 6 * FLOATS), gl.STREAM_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    const sx = (2 * zoom) / viewW, sy = (-2 * zoom) / viewH;
    const drawRuns = (rs: { page: number; first: number; count: number }[]) => {
      for (const r of rs) {
        gl.bindTexture(gl.TEXTURE_2D, r.page >= COMPOSITE_PAGE ? this.batch.composites.get(r.page) ?? null : this.atlas.pages[r.page]);
        gl.drawArrays(gl.TRIANGLES, r.first, r.count);
      }
    };

    gl.depthMask(true);
    gl.stencilMask(0xff);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.STENCIL_TEST);

    // 1. depth pass: nearest picture per pixel, its role in the stencil
    gl.colorMask(false, false, false, false);
    gl.depthFunc(gl.LESS);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.useProgram(this.depthProg);
    gl.uniform2f(this.ud.u_scale, sx, sy);
    gl.uniform1i(this.ud.u_tex, 0);
    gl.uniform1f(this.ud.u_cut, SIL_CUT / 255);
    const roles = [SilRole.Occluder, SilRole.Unit, SilRole.Other];
    for (let k = 0; k < 3; k++) {
      gl.stencilFunc(gl.ALWAYS, roles[k], 0xff);
      drawRuns(runs[k]);
    }

    // 2. silhouettes: behind something (GREATER), and that something is an occluder (stencil 1)
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.GREATER);
    gl.stencilFunc(gl.EQUAL, SilRole.Occluder, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.silProg);
    gl.uniform2f(this.us.u_scale, sx, sy);
    gl.uniform1i(this.us.u_tex, 0);
    gl.uniform1f(this.us.u_cut, SIL_CUT / 255);
    gl.uniform1f(this.us.u_alpha, SIL_ALPHA);
    drawRuns(runs[3]);

    // the rest of the frame (and the Compositor next frame) expects none of this
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);
  }
}
