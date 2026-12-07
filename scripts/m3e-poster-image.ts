// The picture half of scripts/m3e-poster.ts: decodes an image at the poster's size (ffmpeg, cover-cropped), finds its
// palette (k-means in OKLab), labels every pixel with its nearest palette colour, and cuts the picture into a quadtree of
// cells that each hold mostly one colour: coarse where it is flat, fine where it has detail or where a region asks.
import { execFileSync } from 'node:child_process';

export type Picture = { w: number; h: number; lab: Float32Array; rgb: Uint8Array };

/** The image cover-cropped to w × h pixels (RGB, and OKLab per pixel). */
export function decode(file: string, w: number, h: number): Picture {
  const rgb = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=area,crop=${w}:${h}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 1 << 28 },
  );
  if (rgb.length !== w * h * 3) throw new Error(`ffmpeg gave ${rgb.length} bytes for ${w}×${h}`);
  const lab = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const [L, a, b] = oklab(rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!);
    lab[i * 3] = L;
    lab[i * 3 + 1] = a;
    lab[i * 3 + 2] = b;
  }
  return { w, h, lab, rgb: new Uint8Array(rgb) };
}

const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));

export function oklab(r8: number, g8: number, b8: number): [number, number, number] {
  const r = lin(r8),
    g = lin(g8),
    b = lin(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function hex([L, a, b]: readonly number[]): string {
  const l = (L! + 0.3963377774 * a! + 0.2158037573 * b!) ** 3;
  const m = (L! - 0.1055613458 * a! - 0.0638541728 * b!) ** 3;
  const s = (L! - 0.0894841775 * a! - 1.291485548 * b!) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return '#' + rgb.map((c) => gam(c).toString(16).padStart(2, '0')).join('');
}

/** A seeded random source (mulberry32), so the same image and seed give the same poster. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const d2 = (p: Float32Array, i: number, c: readonly number[]) => (p[i]! - c[0]!) ** 2 + (p[i + 1]! - c[1]!) ** 2 + (p[i + 2]! - c[2]!) ** 2;

/** k colours (OKLab) by k-means++, darkest first. Chroma counts a little more than lightness, so small vivid areas
 * (leaves, a shirt) keep a colour of their own. */
export function palette(pic: Picture, k: number, seed: number): number[][] {
  const n = pic.w * pic.h,
    rand = rng(seed),
    p = pic.lab;
  const centres: number[][] = [];
  const first = Math.floor(rand() * n) * 3;
  centres.push([p[first]!, p[first + 1]!, p[first + 2]!]);
  const best = new Float64Array(n).fill(Infinity);
  while (centres.length < k) {
    let sum = 0;
    const c = centres.at(-1)!;
    for (let i = 0; i < n; i++) sum += best[i] = Math.min(best[i]!, d2(p, i * 3, c));
    // the next centre: a pixel picked with odds by its distance from the centres so far
    let left = rand() * sum,
      pick = 0;
    while (pick < n - 1) {
      left -= best[pick]!;
      if (left <= 0) break;
      pick++;
    }
    centres.push([p[pick * 3]!, p[pick * 3 + 1]!, p[pick * 3 + 2]!]);
  }
  const label = new Uint8Array(n);
  for (let it = 0; it < 24; it++) {
    const acc = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const l = nearest(centres, p, i * 3);
      label[i] = l;
      const s = acc[l]!;
      s[0]! += p[i * 3]!;
      s[1]! += p[i * 3 + 1]!;
      s[2]! += p[i * 3 + 2]!;
      s[3]!++;
    }
    acc.forEach((s, j) => {
      if (s[3]) centres[j] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!];
    });
  }
  return centres.sort((a, b) => a[0]! - b[0]!);
}

function nearest(centres: number[][], p: Float32Array, i: number): number {
  let bi = 0,
    bd = Infinity;
  for (let j = 0; j < centres.length; j++) {
    const c = centres[j]!;
    // chroma weighted 1.6×: hue differences read more than small lightness steps in flat illustration
    const d = (p[i]! - c[0]!) ** 2 + 2.56 * ((p[i + 1]! - c[1]!) ** 2 + (p[i + 2]! - c[2]!) ** 2);
    if (d < bd) {
      bd = d;
      bi = j;
    }
  }
  return bi;
}

/** The palette back from the labels: each label's mean colour. */
function paletteOf(pic: Picture, lab: Uint8Array, k: number): number[][] {
  const acc = Array.from({ length: k }, () => [0, 0, 0, 0]);
  for (let i = 0; i < lab.length; i++) {
    const s = acc[lab[i]!]!;
    for (let c = 0; c < 3; c++) s[c]! += pic.lab[i * 3 + c]!;
    s[3]!++;
  }
  return acc.map((s) => (s[3] ? [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!] : [9, 9, 9]));
}

/** Each pixel's palette index, cleaned by one 3×3 majority pass so speckle does not make cells split. */
export function labels(pic: Picture, centres: number[][]): Uint8Array {
  const { w, h } = pic;
  const raw = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) raw[i] = nearest(centres, pic.lab, i * 3);
  const out = new Uint8Array(w * h);
  const count = new Uint16Array(centres.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      count.fill(0);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx)),
            yy = Math.min(h - 1, Math.max(0, y + dy));
          count[raw[yy * w + xx]!]!++;
        }
      let b = raw[y * w + x]!;
      for (let j = 0; j < count.length; j++) if (count[j]! > count[b]!) b = j;
      out[y * w + x] = b;
    }
  return out;
}

/** A quadtree cell in the picture's pixels: its dominant palette colour, how much of it that colour holds (purity), and
 * the dominant colour's own spread inside it (centre, axes, angle), for fitting a shape to it. */
export type Cell = {
  x: number;
  y: number;
  size: number;
  level: number;
  label: number;
  purity: number;
  leaf: boolean;
  cx: number;
  cy: number;
  /** standard deviations of the dominant colour along its main axes, and the main axis' angle (degrees) */
  sa: number;
  sb: number;
  angle: number;
  /** the luminance gradient's flow direction (degrees, along the edges), and how clear it is (0–1) */
  flow: number;
  coherence: number;
  /** the palette colour nearest the cell's mean colour */
  mean: number;
};

export type SplitRule = (x: number, y: number, size: number) => { minSize: number; maxSize: number; purity: number };

/** Cuts the picture into cells, root squares of `root` pixels, each split in four while it holds less than the rule's
 * purity and is bigger than its minimum size. Every cell is returned, coarse first: a poster draws them in this order,
 * so each finer cell is laid over the coarser one around it. */
export function quadtree(pic: Picture, lab: Uint8Array, k: number, root: number, rule: SplitRule): Cell[] {
  const cells: Cell[] = [];
  const centres = paletteOf(pic, lab, k);
  const visit = (x: number, y: number, size: number, level: number) => {
    const c = measure(pic, lab, k, x, y, size, level, centres);
    if (!c) return;
    const r = rule(x + size / 2, y + size / 2, size);
    c.leaf = size <= r.maxSize * 1.01 && (c.purity >= r.purity || size / 2 < r.minSize * 0.98);
    cells.push(c);
    if (!c.leaf)
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const)
        visit(x + (dx * size) / 2, y + (dy * size) / 2, size / 2, level + 1);
  };
  for (let y = 0; y < pic.h; y += root) for (let x = 0; x < pic.w; x += root) visit(x, y, root, 0);
  return cells.sort((a, b) => a.level - b.level);
}

function measure(pic: Picture, lab: Uint8Array, k: number, x0: number, y0: number, size: number, level: number, centres: number[][]): Cell | null {
  const x1 = Math.min(pic.w, Math.round(x0 + size)),
    y1 = Math.min(pic.h, Math.round(y0 + size));
  const xs = Math.round(x0),
    ys = Math.round(y0);
  if (x1 <= xs || y1 <= ys) return null;
  const count = new Uint32Array(k);
  for (let y = ys; y < y1; y++) for (let x = xs; x < x1; x++) count[lab[y * pic.w + x]!]!++;
  let label = 0;
  for (let j = 1; j < k; j++) if (count[j]! > count[label]!) label = j;
  const total = (x1 - xs) * (y1 - ys);
  // the dominant colour's moments, and the structure tensor of luminance
  let n = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    syy = 0,
    sxy = 0,
    jxx = 0,
    jyy = 0,
    jxy = 0;
  const m = [0, 0, 0];
  const L = (x: number, y: number) => pic.lab[(Math.min(pic.h - 1, Math.max(0, y)) * pic.w + Math.min(pic.w - 1, Math.max(0, x))) * 3]!;
  for (let y = ys; y < y1; y++)
    for (let x = xs; x < x1; x++) {
      const gx = L(x + 1, y) - L(x - 1, y),
        gy = L(x, y + 1) - L(x, y - 1);
      jxx += gx * gx;
      jyy += gy * gy;
      jxy += gx * gy;
      const q = (y * pic.w + x) * 3;
      m[0]! += pic.lab[q]!;
      m[1]! += pic.lab[q + 1]!;
      m[2]! += pic.lab[q + 2]!;
      if (lab[y * pic.w + x] !== label) continue;
      n++;
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
    }
  const cx = sx / n + 0.5,
    cy = sy / n + 0.5;
  const vxx = sxx / n - (cx - 0.5) ** 2 + 1 / 12,
    vyy = syy / n - (cy - 0.5) ** 2 + 1 / 12,
    vxy = sxy / n - (cx - 0.5) * (cy - 0.5);
  const tr = vxx + vyy,
    det = vxx * vyy - vxy * vxy,
    disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc,
    l2 = Math.max(0.01, tr / 2 - disc);
  const angle = (Math.atan2(2 * vxy, vxx - vyy) / 2) * (180 / Math.PI);
  // edges run perpendicular to the gradient
  const flow = (Math.atan2(2 * jxy, jxx - jyy) / 2) * (180 / Math.PI) + 90;
  const jt = jxx + jyy;
  const coherence = jt > 1e-9 ? Math.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / jt : 0;
  return {
    x: x0,
    y: y0,
    size,
    level,
    label,
    purity: count[label]! / total,
    leaf: true,
    cx,
    cy,
    sa: Math.sqrt(l1),
    sb: Math.sqrt(l2),
    angle,
    flow,
    coherence,
    mean: nearest(centres, new Float32Array(m.map((v) => v / total)), 0),
  };
}

/** The image's own size in pixels. */
export function imageSize(file: string): { w: number; h: number } {
  const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  });
  const [w, h] = out.trim().split(',').map(Number);
  return { w: w!, h: h! };
}

/** Maps a point of the image to the poster, as decode crops it (scaled to cover, centred). */
export function coverMap(img: { w: number; h: number }, W: number, H: number) {
  const k = Math.max(W / img.w, H / img.h);
  const ox = (img.w - W / k) / 2,
    oy = (img.h - H / k) / 2;
  return { k, x: (x: number) => (x - ox) * k, y: (y: number) => (y - oy) * k };
}
