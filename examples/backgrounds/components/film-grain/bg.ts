// Shared by the background components (mesh-gradient, film-grain, dot-field, light-sweep, halftone-dots): each folder
// keeps its own copy so it builds alone, and scripts/official-package.ts refuses to pack when the copies differ.
// Each draws one fragment shader over its box with WebGL: every pixel is a function of t, the props and the scheme's
// colours alone (noise from a hash, never a random source), so a frame renders the same every time, in any order.

/** What renderAt's ctx gives a component (runtime/runtime.ts componentCtx). */
export type Ctx = {
  ease: (ease: unknown, s: number, dur?: number) => number;
  token: (name: string) => string;
  width: number;
  height: number;
  /** Seconds the element is on screen. */
  duration: number;
  fps: number;
  frame: number;
  theme: 'light' | 'dark';
};

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Set a style only when it changed (most frames change little). */
export function set(e: HTMLElement, prop: string, v: string) {
  const st = e.style as unknown as Record<string, string>;
  if (st[prop] !== v) st[prop] = v;
}

export type Rgb = [number, number, number];

/** A CSS colour as 0–1 RGB: #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() (anything else: mid grey). */
export function rgbOf(c: string): Rgb {
  const v = String(c ?? '').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) return [...m[1]!].map((d) => parseInt(d + d, 16) / 255) as Rgb;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1]!.slice(i, i + 2), 16) / 255) as Rgb;
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
  if (m) return [m[1], m[2], m[3]].map((n) => clamp(Number(n) / 255)) as Rgb;
  return [0.5, 0.5, 0.5];
}

/** A scheme role's colour in the theme shown ("primary" → md.sys.color.primary), or a colour written out. */
export function colorOf(ctx: Pick<Ctx, 'token'>, role: string): Rgb {
  const r = String(role ?? '').trim();
  if (/^(#|rgb)/i.test(r)) return rgbOf(r);
  return rgbOf(ctx.token(`md.sys.color.${r}`));
}

/** The colours a comma list names ("primary, #ff8800, tertiary-container"), or the fallback when it names none. */
export function colorsOf(ctx: Pick<Ctx, 'token'>, list: string, fallback: string[]): Rgb[] {
  const named = String(list ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  return (named.length ? named : fallback).map((c) => colorOf(ctx, c));
}

/** Opacity for a background that fades in over `fade` seconds from its start and out over the last `fade` (0: none). */
export function fadeOf(t: number, ctx: Pick<Ctx, 'duration'>, fade: number): number {
  if (!(fade > 0)) return 1;
  const end = ctx.duration > 0 && Number.isFinite(ctx.duration) ? clamp((ctx.duration - t) / fade) : 1;
  return Math.min(clamp(t / fade), end);
}

/** The beats a list names, in seconds from the element's start ("1.6, 3.2" → [1.6, 3.2]; nothing: none). */
export const beatsOf = (list: string) =>
  String(list ?? '')
    .split(',')
    .filter((b) => b.trim())
    .map((b) => Number(b.trim()))
    .filter((b) => Number.isFinite(b) && b >= 0)
    .sort((a, b) => a - b);

/** How far the latest beat's one-shot move has run at t, 0 to 1, on its own curve over `dur` seconds (0: no move is
 * running). A move that starts on a beat cuts the one before it short. */
export function beatAt(t: number, beats: number[], dur: number, ctx: Pick<Ctx, 'ease'>, curve = 'inOut(2)'): number {
  let at = -1;
  for (const b of beats) if (b <= t) at = b;
  if (at < 0 || t - at >= dur) return 0;
  return clamp(ctx.ease({ curve, dur }, t - at));
}

/** Noise every shader shares: a hash, smooth value noise and a few octaves of it. */
export const NOISE = `
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
`;

type Uniform = number | number[];

/** One fragment shader drawn over a canvas that fills the element. `scale` renders a smooth field at a fraction of
 * the box's pixels (the browser scales it up); crisp ones (dots, grain) use 1. */
export class Shader {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private prog: WebGLProgram | null = null;
  private loc = new Map<string, WebGLUniformLocation | null>();

  constructor(host: HTMLElement, frag: string) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.replaceChildren(this.canvas);
    set(host, 'display', 'block');
    set(host, 'position', 'relative');
    this.gl = this.canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: false,
    });
    const gl = this.gl;
    if (!gl) return;
    const shader = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(sh)}`);
      return sh;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, NOISE + frag));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`shader: ${gl.getProgramInfoLog(prog)}`);
    gl.useProgram(prog);
    // one triangle that covers the viewport
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    this.prog = prog;
  }

  /** Draw a frame at the box's size (in CSS px) times `scale`, but never at more pixels than the box shows at (a small
   * preview draws a small canvas), with these uniforms (uRes and uT are set here). Uniforms in frame pixels come from
   * a function of `k`, the canvas pixels per frame pixel. */
  draw(w: number, h: number, scale: number, t: number, uniforms: Record<string, Uniform> | ((k: number) => Record<string, Uniform>)) {
    const gl = this.gl;
    if (!gl || !this.prog) return;
    const shown = this.canvas.getBoundingClientRect().width * (globalThis.devicePixelRatio || 1);
    // a preview smaller than the frame draws at 70% of the pixels it shows (still smooth, half the GPU's work); a
    // render, which shows the whole frame, draws at `scale`
    const k = shown > 0 && shown < w ? clamp(Math.min(scale, (shown / w) * 0.7), 0.05, scale) : scale;
    const cw = Math.max(1, Math.round(w * k));
    const ch = Math.max(1, Math.round(h * k));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    gl.viewport(0, 0, cw, ch);
    this.uni('uRes', [cw, ch]);
    this.uni('uT', t);
    for (const [name, v] of Object.entries(typeof uniforms === 'function' ? uniforms(cw / w) : uniforms)) this.uni(name, v);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private uni(name: string, v: Uniform) {
    const gl = this.gl!;
    if (!this.loc.has(name)) this.loc.set(name, gl.getUniformLocation(this.prog!, name));
    const l = this.loc.get(name);
    if (!l) return;
    if (typeof v === 'number') gl.uniform1f(l, v);
    else if (v.length === 2) gl.uniform2fv(l, v);
    else if (v.length === 3) gl.uniform3fv(l, v);
    else if (v.length === 4) gl.uniform4fv(l, v);
    else gl.uniform3fv(l, v);
  }
}
