// Colour grading for adjustment elements: one definition of the grade, read by the stage's WebGL pass (runtime/adjust.ts)
// in the Studio preview, the web version's export and the desktop render alike, so what is judged is what renders.
// The maths is written twice on purpose, side by side: GRADE_GLSL is what paints, gradePixel is the same steps in
// TypeScript for tests and for checking a painted frame. Change one, change the other (test/grade.test.ts holds them
// together on a grid of colours).
//
// The order is a colourist's: white balance and exposure in linear light, contrast about mid grey, saturation against
// Rec. 709 luma, back to display values (sRGB), the master curve, then the LUT (.cube, whose input is display values,
// as LUTs for Rec. 709 / sRGB delivery are made), and finally the element's opacity mixes the graded picture over the
// untouched one, as After Effects' adjustment layer opacity does.

/** What an adjustment element grades by. Numbers are keyframeable props of the element; neutral values change nothing. */
export type Grade = {
  /** Stops of light: +1 doubles it. Neutral 0. */
  exposure: number;
  /** -1 (flat) to 1 (punchy), a power about 18 % grey in linear light. Neutral 0. */
  contrast: number;
  /** 0 (grey) to 2; 1 is neutral. */
  saturation: number;
  /** -1 (cool, blue) to 1 (warm, amber). Neutral 0. */
  temperature: number;
  /** -1 (green) to 1 (magenta). Neutral 0. */
  tint: number;
  /** The master curve: [in, out] points on display values 0–1, joined by a monotone cubic. Neutral: none. */
  curve?: [number, number][];
  /** How much of the LUT's change to take, 0–1. */
  lutMix: number;
};

export const NEUTRAL: Grade = { exposure: 0, contrast: 0, saturation: 1, temperature: 0, tint: 0, lutMix: 1 };

/** The props an adjustment element has besides the common ones (core/props.ts). lut names a .cube file in media/. */
export const ADJUSTMENT_PROPS = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'curve', 'lut', 'lutMix'] as const;

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The grade an element's props say at one moment (props already keyframed). */
export function gradeOf(p: Record<string, unknown>): Grade {
  const curve = Array.isArray(p.curve)
    ? (p.curve as unknown[])
        .filter((q): q is [number, number] => Array.isArray(q) && q.length === 2 && q.every((n) => typeof n === 'number'))
        .map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)] as [number, number])
    : undefined;
  return {
    exposure: clamp(num(p.exposure, 0), -8, 8),
    contrast: clamp(num(p.contrast, 0), -1, 1),
    saturation: clamp(num(p.saturation, 1), 0, 2),
    temperature: clamp(num(p.temperature, 0), -1, 1),
    tint: clamp(num(p.tint, 0), -1, 1),
    ...(curve && curve.length >= 2 ? { curve } : {}),
    lutMix: clamp(num(p.lutMix, 1), 0, 1),
  };
}

/** A 3D LUT as a .cube file gives it: size³ RGB triples, red fastest, and the input range. */
export type Cube = { size: number; data: Float32Array; min: [number, number, number]; max: [number, number, number]; title?: string };

/** Reads a .cube file (Adobe / Resolve 3D LUT). A 1D LUT, a size outside 2–128 or a wrong count is an error. */
export function parseCube(text: string): Cube {
  let size = 0,
    title: string | undefined;
  let min: [number, number, number] = [0, 0, 0],
    max: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [key, ...rest] = line.split(/\s+/);
    if (key === 'TITLE') title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (key === 'LUT_3D_SIZE') size = Number(rest[0]);
    else if (key === 'LUT_1D_SIZE') throw new Error('a 1D LUT (LUT_1D_SIZE): use the curve prop for per-value changes, or export the LUT as 3D');
    else if (key === 'DOMAIN_MIN') min = rest.slice(0, 3).map(Number) as [number, number, number];
    else if (key === 'DOMAIN_MAX') max = rest.slice(0, 3).map(Number) as [number, number, number];
    else if (/^[-+.\d]/.test(key)) values.push(Number(key), Number(rest[0]), Number(rest[1]));
  }
  if (!Number.isInteger(size) || size < 2 || size > 128) throw new Error(`LUT_3D_SIZE must be 2 to 128 (found ${size || 'none'})`);
  if (values.length !== size ** 3 * 3) throw new Error(`a ${size}³ LUT has ${size ** 3} rows; this one has ${values.length / 3}`);
  if (values.some((v) => !Number.isFinite(v))) throw new Error('the LUT has a value that is not a number');
  return { size, data: Float32Array.from(values), min, max, ...(title ? { title } : {}) };
}

/** The master curve as 256 samples (monotone cubic, Fritsch–Carlson, so it never overshoots between points). */
export function curveTable(points: [number, number][] | undefined): Float32Array {
  const t = new Float32Array(256);
  const pts = [...(points ?? [])].sort((a, b) => a[0] - b[0]).filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
  if (pts.length < 2) {
    for (let i = 0; i < 256; i++) t[i] = i / 255;
    return t;
  }
  const n = pts.length,
    d: number[] = [],
    m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i],
      b = m[i + 1] / d[i],
      s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m[i] = k * a * d[i];
      m[i + 1] = k * b * d[i];
    }
  }
  for (let j = 0; j < 256; j++) {
    const x = j / 255;
    let i = 0;
    while (i < n - 2 && x > pts[i + 1][0]) i++;
    if (x <= pts[0][0]) t[j] = pts[0][1];
    else if (x >= pts[n - 1][0]) t[j] = pts[n - 1][1];
    else {
      const h = pts[i + 1][0] - pts[i][0],
        u = (x - pts[i][0]) / h,
        u2 = u * u,
        u3 = u2 * u;
      t[j] = clamp((2 * u3 - 3 * u2 + 1) * pts[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * pts[i + 1][1] + (u3 - u2) * h * m[i + 1], 0, 1);
    }
  }
  return t;
}

/** Per-channel gains for white balance, in linear light, normalised so a grey's luma stays where it was. */
export function balance(temperature: number, tint: number): [number, number, number] {
  const r = Math.pow(2, 0.3 * temperature + 0.15 * tint),
    g = Math.pow(2, -0.3 * tint),
    b = Math.pow(2, -0.3 * temperature + 0.15 * tint);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toDisplay = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const MID = 0.18;

/** The grade's look-up, trilinear, as the shader samples it: display values in, display values out. */
function sampleCube(cube: Cube, rgb: [number, number, number]): [number, number, number] {
  const n = cube.size;
  const at = rgb.map((v, k) => clamp((v - cube.min[k]) / (cube.max[k] - cube.min[k]), 0, 1) * (n - 1));
  const i0 = at.map((v) => Math.min(Math.floor(v), n - 2)),
    f = at.map((v, k) => v - i0[k]);
  const px = (r: number, g: number, b: number, k: number) => cube.data[((b * n + g) * n + r) * 3 + k];
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const c = (dr: number, dg: number, db: number) => px(i0[0] + dr, i0[1] + dg, i0[2] + db, k);
    const x00 = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * f[0],
      x10 = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * f[0],
      x01 = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * f[0],
      x11 = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * f[0];
    const y0 = x00 + (x10 - x00) * f[1],
      y1 = x01 + (x11 - x01) * f[1];
    out[k] = y0 + (y1 - y0) * f[2];
  }
  return out;
}

/** One display-value pixel through the grade (the shader's steps in the same order); mix is the element's opacity. */
export function gradePixel(rgb: [number, number, number], g: Grade, mix = 1, cube?: Cube | null, table = curveTable(g.curve)): [number, number, number] {
  const wb = balance(g.temperature, g.tint),
    e = Math.pow(2, g.exposure),
    k = 1 + g.contrast;
  let c = rgb.map((v, i) => toLinear(v) * wb[i] * e);
  c = c.map((v) => MID * Math.pow(Math.max(v, 0) / MID, k));
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  c = c.map((v) => y + (v - y) * g.saturation);
  let d = c.map((v) => clamp(toDisplay(clamp(v, 0, 1)), 0, 1));
  d = d.map((v) => {
    const x = v * 255,
      i = Math.min(Math.floor(x), 254);
    return table[i] + (table[i + 1] - table[i]) * (x - i);
  });
  if (cube) {
    const l = sampleCube(cube, d as [number, number, number]);
    d = d.map((v, i) => v + (clamp(l[i], 0, 1) - v) * g.lutMix);
  }
  return rgb.map((v, i) => v + (d[i] - v) * mix) as [number, number, number];
}

/** The fragment shader (WebGL 2): the same steps as gradePixel. u_src is the picture under the element, u_curve the
 * 256-sample curve, u_lut the LUT as an RGB float 3D texture read by texelFetch (trilinear by hand, so no float filtering
 * extension is needed and every GPU, or none, samples it alike). */
export const GRADE_GLSL = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D u_src;
uniform sampler2D u_curve;
uniform sampler3D u_lut;
uniform vec3 u_wb;
uniform float u_exposure, u_contrast, u_saturation, u_lutMix, u_mix;
uniform int u_lutSize;
uniform vec3 u_lutMin, u_lutMax;
in vec2 v_uv;
out vec4 o;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 toDisplay(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float curve(float v) {
  float x = v * 255.0;
  float i = min(floor(x), 254.0);
  float a = texelFetch(u_curve, ivec2(int(i), 0), 0).r, b = texelFetch(u_curve, ivec2(int(i) + 1, 0), 0).r;
  return a + (b - a) * (x - i);
}
vec3 lut(vec3 d) {
  float n = float(u_lutSize);
  vec3 at = clamp((d - u_lutMin) / (u_lutMax - u_lutMin), 0.0, 1.0) * (n - 1.0);
  vec3 i0 = min(floor(at), vec3(n - 2.0));
  vec3 f = at - i0;
  ivec3 p = ivec3(i0);
  vec3 c000 = texelFetch(u_lut, p, 0).rgb, c100 = texelFetch(u_lut, p + ivec3(1, 0, 0), 0).rgb;
  vec3 c010 = texelFetch(u_lut, p + ivec3(0, 1, 0), 0).rgb, c110 = texelFetch(u_lut, p + ivec3(1, 1, 0), 0).rgb;
  vec3 c001 = texelFetch(u_lut, p + ivec3(0, 0, 1), 0).rgb, c101 = texelFetch(u_lut, p + ivec3(1, 0, 1), 0).rgb;
  vec3 c011 = texelFetch(u_lut, p + ivec3(0, 1, 1), 0).rgb, c111 = texelFetch(u_lut, p + ivec3(1, 1, 1), 0).rgb;
  vec3 x00 = mix(c000, c100, f.r), x10 = mix(c010, c110, f.r), x01 = mix(c001, c101, f.r), x11 = mix(c011, c111, f.r);
  return mix(mix(x00, x10, f.g), mix(x01, x11, f.g), f.b);
}
void main() {
  vec4 s = texture(u_src, v_uv);
  // the snapshot is premultiplied; grade the colour, keep the coverage
  vec3 rgb = s.a > 0.0 ? s.rgb / s.a : vec3(0.0);
  vec3 c = toLinear(rgb) * u_wb * u_exposure;
  c = 0.18 * pow(max(c, 0.0) / 0.18, vec3(u_contrast));
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = y + (c - y) * u_saturation;
  vec3 d = clamp(toDisplay(clamp(c, 0.0, 1.0)), 0.0, 1.0);
  d = vec3(curve(d.r), curve(d.g), curve(d.b));
  if (u_lutSize > 1) d = mix(d, clamp(lut(d), 0.0, 1.0), u_lutMix);
  o = vec4(mix(rgb, d, u_mix) * s.a, s.a);
}`;
