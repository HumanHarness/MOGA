// <ink-reveal>: ink blooms across the frame. Drops land one after another (seeded, so every render matches), spread and
// run together like ink in water (a distance field drawn on the GPU joins them) until the frame is one colour; the
// cut happens under it, then the ink is eaten away by blooms of the new shot, which run together the same way.
import { COVER, REVEAL, baseCss, clamp, h, hash, paletteOf, phase, type Ctx } from './cover.ts';

type Props = { drops: number; seed: number; palette: string; hold: number; progress: number };

/** Where each drop lands and when, as fractions: x, y of the frame, `at` 0–0.5 of the phase it starts growing, and
 * its size relative to the others. The first lands near the middle; the rest scatter. */
export function dropsOf(n: number, seed: number): { x: number; y: number; at: number; size: number }[] {
  return Array.from({ length: n }, (_, i) => ({
    x: i === 0 ? 0.42 + 0.16 * hash(seed, 1) : 0.05 + 0.9 * hash(seed + i, 2),
    y: i === 0 ? 0.4 + 0.2 * hash(seed, 3) : 0.05 + 0.9 * hash(seed + i, 4),
    at: i === 0 ? 0 : 0.5 * hash(seed + i, 5),
    size: 0.7 + 0.6 * hash(seed + i, 6),
  }));
}

const MAX = 24;

// Ink is a field of drops joined like metaballs: a smooth minimum of their distances (it bridges drops closer than
// uS, the way ink runs together), cut to a hard edge one pixel wide. The holes of the new shot are a second field cut
// out of it. A distance field costs the same at any size and draws on the GPU; a blur filter over the frame did not.
const FRAG = `precision highp float;
uniform vec2 uRes;
uniform float uK;
uniform float uNi;
uniform float uNh;
uniform float uFull;
uniform float uS;
uniform vec3 uCol;
uniform vec3 uInk[${MAX}];
uniform vec3 uHole[${MAX}];
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uK - gl_FragCoord.y) / uK;
  float a = 1e5;
  float b = 1e5;
  // only the drops that have landed are passed; once one covers the frame the ink is whole and needs no loop
  if (uFull > 0.5) a = -1e5;
  else
    for (int i = 0; i < ${MAX}; i++) {
      if (float(i) >= uNi) break;
      a = smin(a, length(p - uInk[i].xy) - uInk[i].z, uS);
    }
  for (int i = 0; i < ${MAX}; i++) {
    if (float(i) >= uNh) break;
    b = smin(b, length(p - uHole[i].xy) - uHole[i].z, uS);
  }
  float px = 1.0 / uK;
  float ink = clamp(0.5 - a / px, 0.0, 1.0) * clamp(0.5 + b / px, 0.0, 1.0);
  gl_FragColor = vec4(uCol * ink, ink);
}`;

/** A CSS colour as 0–1 RGB: #rgb, #rrggbb(aa) or rgb()/rgba() (anything else: mid grey). */
export function rgbOf(c: string): [number, number, number] {
  const v = String(c ?? '').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) return [...m[1]!].map((d) => parseInt(d + d, 16) / 255) as [number, number, number];
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1]!.slice(i, i + 2), 16) / 255) as [number, number, number];
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
  if (m) return [m[1], m[2], m[3]].map((n) => clamp(Number(n) / 255)) as [number, number, number];
  return [0.5, 0.5, 0.5];
}

/** One fragment shader over a canvas, drawn at the size the canvas shows at (never above the frame's own pixels), so
 * a small preview draws few pixels. */
class Field {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderingContext | null;
  private prog: WebGLProgram | null = null;
  private loc = new Map<string, WebGLUniformLocation | null>();

  constructor() {
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    this.gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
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
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`shader: ${gl.getProgramInfoLog(prog)}`);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    this.prog = prog;
  }

  /** Draw a frame W × H (frame px) with these uniforms; uRes and uK (canvas px per frame px) are set here. */
  draw(W: number, H: number, uniforms: Record<string, number | number[]>) {
    const gl = this.gl;
    if (!gl || !this.prog) return;
    const shown = this.canvas.getBoundingClientRect().width * (globalThis.devicePixelRatio || 1);
    // a preview smaller than the frame draws at 70% of the pixels it shows (the edge stays smooth, the GPU does half
    // the work); a render, which shows the whole frame, draws every pixel
    const k = shown > 0 && shown < W ? clamp((shown / W) * 0.7, 0.05, 1) : 1;
    const cw = Math.max(1, Math.round(W * k));
    const ch = Math.max(1, Math.round(H * k));
    if (this.canvas.width !== cw || this.canvas.height !== ch) [this.canvas.width, this.canvas.height] = [cw, ch];
    gl.viewport(0, 0, cw, ch);
    for (const [name, v] of Object.entries({ ...uniforms, uRes: [W, H], uK: cw / W })) {
      if (!this.loc.has(name)) this.loc.set(name, gl.getUniformLocation(this.prog, name));
      const l = this.loc.get(name);
      if (!l) continue;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 2) gl.uniform2fv(l, v);
      else gl.uniform3fv(l, v);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export default class InkReveal extends HTMLElement {
  private field?: Field;

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.field) {
      this.field = new Field();
      this.replaceChildren(h('style', '', baseCss('ink-reveal')), this.field.canvas);
    }
    const n = Math.round(clamp(p.drops || 9, 3, MAX));
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const [main] = paletteOf(p.palette);
    const drops = dropsOf(n, Math.round(p.seed ?? 7));
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.06, p.progress ?? -1);
    const diag = Math.hypot(W, H);
    const ink: number[] = [];
    const holes: number[] = [];
    let full = false;
    // every drop must reach the far corner by the end, wherever it landed; the first, largest drop leads
    drops.forEach((d) => {
      const reach = Math.hypot(Math.max(d.x, 1 - d.x) * W, Math.max(d.y, 1 - d.y) * H) * 1.08;
      const grow = (q: number, e: unknown) => ctx.ease(e, clamp((q - d.at) / (1 - d.at)), 1);
      const ri = Math.min(reach, grow(cover, COVER) * diag * 0.55 * d.size + (cover >= 1 ? reach : 0));
      const ro = Math.min(reach, grow(reveal, REVEAL) * diag * 0.55 * d.size + (reveal >= 1 ? reach : 0));
      if (ri >= reach / 1.08) full = true;
      if (ri > 0) ink.push(d.x * W, d.y * H, ri);
      if (ro > 0) holes.push(d.x * W, d.y * H, ro);
    });
    this.field.draw(W, H, {
      uNi: ink.length / 3,
      uNh: holes.length / 3,
      uFull: full ? 1 : 0,
      uS: (96 * H) / 1080,
      uCol: rgbOf(ctx.token(`md.sys.color.${main}`)),
      'uInk[0]': ink.length ? ink : [0, 0, 0],
      'uHole[0]': holes.length ? holes : [0, 0, 0],
    });
  }
}
