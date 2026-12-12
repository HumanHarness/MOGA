// Adjustment elements on the stage: everything drawn under one (its composition's ground and the elements before it)
// is laid out inside a <canvas content="drawable"> (HTML-in-Canvas, Chromium 157+), and each frame the canvas draws
// that snapshot through the grade (core/grade.ts) in WebGL. The desktop render, the web version's export and a
// Chromium preview (WebView2) all paint here, so the picture judged is the picture rendered.
//
// Where the browser cannot draw HTML into a canvas (WKWebView, Safari, Firefox), the same elements sit in a plain box
// under an SVG filter that does the same steps with the LUT fitted to what a filter can do (core/lut-fit.ts), and
// `exact` says so; renders never take this path.
import { GRADE_GLSL, NEUTRAL, balance, curveTable, parseCube, type Cube, type Grade } from '../core/grade.ts';
import { fitLut, type LutFit } from '../core/lut-fit.ts';

const SVG = 'http://www.w3.org/2000/svg';
let filters = 0;

/** Whether this browser draws HTML into a canvas (and so grades exactly). */
export const htmlInCanvas = (): boolean =>
  typeof (HTMLCanvasElement.prototype as unknown as { requestPaint?: unknown }).requestPaint === 'function' &&
  typeof (CanvasRenderingContext2D.prototype as unknown as { drawElementImage?: unknown }).drawElementImage === 'function' &&
  typeof OffscreenCanvas === 'function';

/** One adjustment element's pass: `holder` is the box the elements under it go into, put where the element sits. */
export type Pass = {
  /** The element placed in the stage (a canvas, or the filtered box). */
  readonly node: HTMLElement;
  /** Where the elements under it go. */
  readonly holder: HTMLElement;
  /** False on the fallback path (the LUT fitted, filter steps rounded in between). */
  readonly exact: boolean;
  set(g: Grade, mix: number, cube: Cube | null): void;
};

type PaintCanvas = HTMLCanvasElement & { requestPaint(): void; onpaint: (() => void) | null };

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;

/** Reads the .cube files adjustment elements name (`url` turns a src into what the page fetches): src → LUT, or null
 * when it could not be read. */
export async function loadCubes(srcs: string[], url: (src: string) => string): Promise<Map<string, Cube | null>> {
  const cubes = new Map<string, Cube | null>();
  await Promise.all(
    [...new Set(srcs)].map(async (src) => {
      try {
        const r = await fetch(url(src));
        if (!r.ok) throw new Error(`${r.status}`);
        cubes.set(src, parseCube(await r.text()));
      } catch (e) {
        console.warn(`LUT ${src}: ${e instanceof Error ? e.message : e}`);
        cubes.set(src, null);
      }
    }),
  );
  return cubes;
}

/**
 * An adjustment element grades everything drawn before it in its group, ground included (After Effects' adjustment
 * layer). What is under it moves into its pass's holder, and the world splits there: the elements after it go on in a
 * new world over the pass, moved by the same camera. A second one takes the first pass along with what lies between
 * them, so grades stack in order. `ids` are the group's adjustment elements in order; `worlds` gains the new worlds.
 * Returns the holder the group's ground is painted in (under the first one, so the grade takes it too).
 */
export function splitWorlds(
  se: HTMLElement,
  worlds: HTMLElement[],
  ids: string[],
  nodes: Map<string, HTMLElement>,
  passes: Map<string, Pass>,
  make: () => Pass,
): HTMLElement | undefined {
  let ground: HTMLElement | undefined;
  for (const id of ids) {
    const a = nodes.get(id)!;
    const top = worlds[worlds.length - 1];
    if (a.parentElement === top) {
      const over = document.createElement('div');
      over.className = 'world';
      while (a.nextSibling) over.appendChild(a.nextSibling);
      se.insertBefore(over, top.nextSibling);
      se.insertBefore(a, over);
      worlds.push(over);
    }
    const pass = make();
    se.insertBefore(pass.node, a);
    while (pass.node.previousSibling) pass.holder.insertBefore(pass.node.previousSibling, pass.holder.firstChild);
    ground ??= pass.holder;
    passes.set(id, pass);
  }
  return ground;
}

// Android's web view (Chromium 158) draws HTML into a canvas, but a canvas drawn so is read back only once: every later
// read (the grade drawn back, a picture of the stage) came back empty, so each exported frame of a graded composition
// was black. There the grade takes the filter, as in Safari (no LUT).
const READS_ONCE = typeof navigator === 'object' && /Android/i.test(navigator.userAgent);

export function makePass(width: number, height: number, n: number): Pass {
  return (htmlInCanvas() && !READS_ONCE && glPass(width, height)) || filterPass(n, width, height);
}

function box(el: HTMLElement, width: number, height: number) {
  el.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px`;
}

function glPass(width: number, height: number): Pass | null {
  const canvas = document.createElement('canvas') as PaintCanvas;
  canvas.setAttribute('content', 'drawable');
  canvas.className = 'adjust';
  box(canvas, width, height);
  const holder = document.createElement('div');
  holder.setAttribute('drawable', '');
  // the elements under it keep their own positions: the holder is the frame, as the scene was
  holder.style.cssText = `position:relative;width:${width}px;height:${height}px;overflow:hidden`;
  canvas.appendChild(holder);
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  // The snapshot is drawn into the canvas in 2D, graded in WebGL off screen and drawn back. Presenting the WebGL
  // context itself showed stale tiles where elements over the canvas changed (Chromium 158), and a 2D canvas keeps its
  // pixels for captures (the web export reads them after the frame) with no preserveDrawingBuffer.
  const g2 = canvas.getContext('2d') as (CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number, w: number, h: number): void }) | null;
  const off = new OffscreenCanvas(canvas.width, canvas.height);
  const gl = off.getContext('webgl2', { premultipliedAlpha: true, antialias: false }) as WebGL2RenderingContext | null;
  if (!gl || !g2 || typeof g2.drawElementImage !== 'function') return null;

  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('grade shader: ' + gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, GRADE_GLSL));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (name: string) => gl.getUniformLocation(prog, name);

  const tex = (unit: number, target: number) => {
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, unit === 0 ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, unit === 0 ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  tex(0, gl.TEXTURE_2D);
  tex(1, gl.TEXTURE_2D);
  tex(2, gl.TEXTURE_3D);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, 2, 2, 2, 0, gl.RGB, gl.FLOAT, new Float32Array(24));
  gl.uniform1i(u('u_src'), 0);
  gl.uniform1i(u('u_curve'), 1);
  gl.uniform1i(u('u_lut'), 2);

  let grade: Grade = NEUTRAL,
    mix = 0,
    curveKey = '',
    cubeNow: Cube | null = null;
  // A host scales the stage to fit its view (runtime/host.ts): the pass then grades as many pixels as the preview shows,
  // not the composition's. A render shows the stage at its own size, so it grades every pixel.
  const stage = canvas.ownerDocument.getElementById('stage');
  const fit = () => {
    const k = Math.min(1, stage ? stage.getBoundingClientRect().width / stage.offsetWidth || 1 : 1);
    const w = Math.max(1, Math.round(width * dpr * k)),
      h = Math.max(1, Math.round(height * dpr * k));
    if (w === canvas.width && h === canvas.height) return;
    canvas.width = off.width = w;
    canvas.height = off.height = h;
  };
  const draw = () => {
    fit();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    g2.reset();
    // drawing places the holder's hit testing and geometry where it is drawn: one to one with the page
    g2.drawElementImage(holder, 0, 0, canvas.width, canvas.height);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const key = JSON.stringify(grade.curve ?? null);
    if (key !== curveKey) {
      curveKey = key;
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 256, 1, 0, gl.RED, gl.FLOAT, curveTable(grade.curve));
    }
    gl.uniform3fv(u('u_wb'), balance(grade.temperature, grade.tint));
    gl.uniform1f(u('u_exposure'), Math.pow(2, grade.exposure));
    gl.uniform1f(u('u_contrast'), 1 + grade.contrast);
    gl.uniform1f(u('u_saturation'), grade.saturation);
    gl.uniform1f(u('u_lutMix'), grade.lutMix);
    gl.uniform1f(u('u_mix'), mix);
    gl.uniform1i(u('u_lutSize'), cubeNow ? cubeNow.size : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    g2.globalCompositeOperation = 'copy';
    g2.drawImage(off, 0, 0);
    g2.globalCompositeOperation = 'source-over';
    if (again) {
      again = false;
      canvas.requestPaint();
    }
  };
  let again = false;
  canvas.onpaint = draw;
  let cubeSet: Cube | null | undefined;
  return {
    node: canvas,
    holder,
    exact: true,
    set(g, m, cube) {
      grade = g;
      mix = m;
      if (cube !== cubeSet) {
        cubeSet = cube;
        cubeNow = cube;
        if (cube) {
          gl.activeTexture(gl.TEXTURE2);
          gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, cube.size, cube.size, cube.size, 0, gl.RGB, gl.FLOAT, cube.data);
          gl.uniform3fv(u('u_lutMin'), cube.min);
          gl.uniform3fv(u('u_lutMax'), cube.max);
        }
      }
      // the grade can change while nothing under it does (a keyed exposure over a still frame)
      canvas.requestPaint();
      again = true;
    },
  };
}

/** A LUT's fit is worked out once per LUT the stage loaded (about 0.2 s). */
const fits = new WeakMap<Cube, LutFit>();
const fitOf = (cube: Cube) => {
  let fit = fits.get(cube);
  if (!fit) fits.set(cube, (fit = fitLut(cube)));
  return fit;
};
const IDENTITY_TABLE = '0 1';

/** No HTML in canvas: a box under an SVG filter (linear-light steps in linearRGB, the curve and the LUT in sRGB). An SVG
 * filter has no 3D look-up, so the LUT is its fit (core/lut-fit.ts): tables, a matrix, tables. Close on looks that are
 * tone and a cast, only nearer on looks that move each hue its own way. */
function filterPass(n: number, width: number, height: number): Pass {
  const holder = document.createElement('div');
  holder.className = 'adjust';
  box(holder, width, height);
  holder.style.overflow = 'hidden';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  const id = `grade-${n}-${++filters}`;
  const f = document.createElementNS(SVG, 'filter');
  f.id = id;
  f.setAttribute('color-interpolation-filters', 'linearRGB');
  f.setAttribute('x', '0');
  f.setAttribute('y', '0');
  f.setAttribute('width', '1');
  f.setAttribute('height', '1');
  const el = (tag: string, attrs: Record<string, string>, parent: Element = f) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent.appendChild(e);
    return e;
  };
  const wb = el('feColorMatrix', { type: 'matrix', result: 'wb' });
  const contrast = el('feComponentTransfer', { result: 'contrast' });
  const ch = ['R', 'G', 'B'].map((c) => el(`feFunc${c}`, { type: 'gamma' }, contrast));
  const sat = el('feColorMatrix', { type: 'matrix', result: 'sat' });
  const curve = el('feComponentTransfer', { 'color-interpolation-filters': 'sRGB', result: 'curve' });
  const cu = ['R', 'G', 'B'].map((c) => el(`feFunc${c}`, { type: 'table' }, curve));
  const sRGB = { 'color-interpolation-filters': 'sRGB' };
  const lut1 = el('feComponentTransfer', { ...sRGB, in: 'curve' });
  const l1 = ['R', 'G', 'B'].map((c) => el(`feFunc${c}`, { type: 'table', tableValues: IDENTITY_TABLE }, lut1));
  const lutM = el('feColorMatrix', { ...sRGB, type: 'matrix' });
  const lut2 = el('feComponentTransfer', { ...sRGB });
  const l2 = ['R', 'G', 'B'].map((c) => el(`feFunc${c}`, { type: 'table', tableValues: IDENTITY_TABLE }, lut2));
  // lutMix: how much of the LUT's change to take, as the shader mixes it
  const lutMix = el('feComposite', { ...sRGB, in2: 'curve', operator: 'arithmetic', result: 'graded' });
  const mixer = el('feComposite', { in: 'graded', in2: 'SourceGraphic', operator: 'arithmetic', 'color-interpolation-filters': 'sRGB' });
  let fitted: Cube | null = null;
  svg.appendChild(f);
  holder.appendChild(svg);
  holder.style.filter = `url(#${id})`;
  return {
    node: holder,
    holder,
    exact: false,
    set(g, mix, cube) {
      if (cube !== fitted) {
        fitted = cube;
        const fit = cube && fitOf(cube);
        for (let c = 0; c < 3; c++) {
          l1[c]!.setAttribute('tableValues', fit ? fit.t1[c]!.map((v) => v.toFixed(5)).join(' ') : IDENTITY_TABLE);
          l2[c]!.setAttribute('tableValues', fit ? fit.t2[c]!.map((v) => v.toFixed(5)).join(' ') : IDENTITY_TABLE);
        }
        const m = fit ? fit.m : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
        const row = (c: number) => `${m[c * 4]} ${m[c * 4 + 1]} ${m[c * 4 + 2]} 0 ${m[c * 4 + 3]}`;
        lutM.setAttribute('values', `${row(0)}  ${row(1)}  ${row(2)}  0 0 0 1 0`);
      }
      const take = cube ? g.lutMix : 0;
      lutMix.setAttribute('k2', String(take));
      lutMix.setAttribute('k3', String(1 - take));
      const b = balance(g.temperature, g.tint).map((v) => v * Math.pow(2, g.exposure));
      wb.setAttribute('values', `${b[0]} 0 0 0 0  0 ${b[1]} 0 0 0  0 0 ${b[2]} 0 0  0 0 0 1 0`);
      const k = 1 + g.contrast;
      for (const c of ch) {
        c.setAttribute('amplitude', String(Math.pow(0.18, 1 - k)));
        c.setAttribute('exponent', String(k));
      }
      const s = g.saturation,
        L = [0.2126, 0.7152, 0.0722];
      const row = (i: number) => L.map((l, j) => l * (1 - s) + (i === j ? s : 0)).join(' ');
      sat.setAttribute('values', `${row(0)} 0 0  ${row(1)} 0 0  ${row(2)} 0 0  0 0 0 1 0`);
      const table = Array.from(curveTable(g.curve))
        .map((v) => v.toFixed(4))
        .join(' ');
      for (const c of cu) c.setAttribute('tableValues', table);
      mixer.setAttribute('k2', String(mix));
      mixer.setAttribute('k3', String(1 - mix));
      holder.style.filter = mix > 0 ? `url(#${id})` : '';
    },
  };
}
