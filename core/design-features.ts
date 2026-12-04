// Design features: what can be measured about colour and layout from the document alone (no render), so a person's
// "颜色有点土" or "太挤了" can become a rule like any motion rule (core/taste-rules.ts reads these).
//
//   colour   each layer's own colour (a text's color, a shape's fill) in OKLCH: lightness 0–1, chroma 0–~0.37, hue
//            in degrees and as a family name; how far it is from the brand's key colours (ΔE in OKLab × 100); a
//            text's contrast against what is painted behind it. Per composition: the background, how many hue families
//            are in play, the strongest chroma.
//   layout   each layer's box at rest in 1080p pixels: how close it comes to the frame's edge, to its nearest
//            neighbour, and to the nearest line it could align to. Per composition: how much of the frame is filled, how
//            far the visual weight sits from the centre, and the step between the headline and the next text size.
//
// Text boxes are estimated from the text (CJK one em a character, Latin about half), so they are close, not exact;
// the render-time layout rules (layout/collision, layout/crowded) measure real boxes.
import { isColor, resolve } from './core.ts';
import { isClear, seenGround } from './ground.ts';
import type { Compiled, CompiledLayer, CompiledGroup } from './types.ts';

export type Oklch = { l: number; c: number; h: number };

const srgbToLinear = (x: number) => {
  x /= 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
};
const hexRgb = (h: string): number[] => {
  h = h.replace('#', '');
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};

/** OKLab of a #hex colour (Björn Ottosson's matrices). */
export function oklab(hex: string): [number, number, number] {
  const [r, g, b] = hexRgb(hex).map(srgbToLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklch(hex: string): Oklch {
  const [l, a, b] = oklab(hex);
  const c = Math.hypot(a, b);
  const h = c < 1e-4 ? 0 : (Math.atan2(b, a) * 180) / Math.PI;
  return { l, c, h: (h + 360) % 360 };
}

/** ΔE in OKLab, × 100 (about 2 is a just-noticeable difference). */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = oklab(a),
    [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100;
}

/** Below this chroma a colour reads as grey, whatever its hue. */
export const NEUTRAL_CHROMA = 0.03;
// OKLCH hue bands, named as a person would say them
const FAMILIES: [number, string][] = [
  [20, 'pink'],
  [45, 'red'],
  [70, 'orange'],
  [100, 'yellow'],
  [160, 'green'],
  [220, 'cyan'],
  [280, 'blue'],
  [330, 'purple'],
  [360, 'pink'],
];
export function hueFamily(o: Oklch): string {
  if (o.c < NEUTRAL_CHROMA) return 'neutral';
  // dark, weak oranges and yellows are what people call brown ("土")
  if (o.h >= 45 && o.h < 100 && o.l < 0.6 && o.c < 0.13) return 'brown';
  return FAMILIES.find(([edge]) => o.h < edge)![1];
}

/** Shortest distance between two hues in degrees (0–180). */
export const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

function sRgbLum(hex: string): number {
  const [r, g, b] = hexRgb(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [sRgbLum(a), sRgbLum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---------------------------------------------------------------- what an element and a composition paint

const color = (v: unknown, c: Compiled): string | undefined => {
  const x = resolve(v, c.tokens, c.meta.theme);
  return isColor(x) ? x : undefined;
};
/** The colour a layer is seen as: a text's colour, a shape's or box's fill (a stroke when it has no fill). */
export function layerColor(c: Compiled, l: CompiledLayer): string | undefined {
  if (l.type === 'text') return color(l.props.color, c);
  if (l.type === 'shape') return color(l.props.fill, c) ?? color(l.props.stroke, c);
  return undefined;
}
export function sceneBackground(c: Compiled, s: CompiledGroup): string | undefined {
  // a group that paints nothing shows the composition's ground; one that paints nothing either, the matte
  return color(s.background && !isClear(s.background) ? s.background : seenGround(c.meta.background), c);
}
/** The brand's key colours: the scheme's primary, secondary and tertiary, and the project's own colour tokens. */
export function brandColors(c: Compiled): string[] {
  const keys = Object.keys(c.tokens).filter(
    (k) => /^md\.sys\.color\.(primary|secondary|tertiary)$/.test(k) || (!k.startsWith('md.') && !k.startsWith('video.') && c.tokens[k].type === 'color'),
  );
  return [...new Set(keys.map((k) => color(`{${k}}`, c)).filter((x): x is string => !!x))];
}

export type Box = { id: string; x: number; y: number; w: number; h: number; layer: CompiledLayer };

/** Rough advance of a text in ems: CJK and full-width one em a character, Latin about half, spaces a third. */
function textEms(text: string): number {
  let n = 0;
  for (const ch of text) n += /\s/.test(ch) ? 0.3 : /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 1 : 0.56;
  return n;
}

/** A layer's box at rest in composition pixels, or null when the document does not say how big it is. */
export function layerBox(c: Compiled, l: CompiledLayer): Box | null {
  const num = (v: unknown) => Number(resolve(v, c.tokens, c.meta.theme));
  const scale = num(l.props.scale) || 1;
  const x = num(l.props.x),
    y = num(l.props.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let w = num(l.props.w) || 0,
    h = num(l.props.h) || 0;
  if (l.type === 'text') {
    const size = num(l.props.fontSize);
    if (!Number.isFinite(size) || size <= 0) return null;
    const text = String(resolve(l.props.text, c.tokens) ?? '');
    const spacing = num(l.props.letterSpacing) || 0;
    const line = (textEms(text) + spacing * Array.from(text).length) * size;
    const lines = w > 0 ? Math.max(1, Math.ceil(line / w)) : 1;
    w = w > 0 ? Math.min(w, line) : line;
    h = lines * size * 1.2;
  }
  if (!(w > 0 && h > 0)) return null;
  return { id: l.id, x: x - (w * scale) / 2, y: y - (h * scale) / 2, w: w * scale, h: h * scale, layer: l };
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const contains = (a: Box, b: Box) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
const gapBetween = (a: Box, b: Box) => Math.hypot(Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w)), Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h)));

/** The colour painted right behind a layer: the topmost box below it that covers its centre, else its composition's background. */
export function behind(c: Compiled, s: CompiledGroup, l: CompiledLayer, boxes: Box[]): string | undefined {
  const me = boxes.find((b) => b.layer === l);
  const i = s.layers.indexOf(l);
  const z = (x: CompiledLayer) => Number(x.props.z) || 0;
  const under = s.layers
    .map((x, k) => ({ x, k }))
    .filter(({ x, k }) => x !== l && (z(x) < z(l) || (z(x) === z(l) && k < i)) && x.type === 'shape')
    .sort((a, b) => z(b.x) - z(a.x) || b.k - a.k);
  for (const { x } of under) {
    const b = boxes.find((bx) => bx.layer === x);
    const fill = color(x.props.fill, c);
    if (!b || !fill) continue;
    const cx = me ? me.x + me.w / 2 : Number(l.props.x),
      cy = me ? me.y + me.h / 2 : Number(l.props.y);
    if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) return fill;
  }
  return sceneBackground(c, s);
}

const round = (v: number, d = 3) => +v.toFixed(d);

type CompositionDesign = { boxes: Box[]; composition: Record<string, number | string> };
const cache = new WeakMap<CompiledGroup, CompositionDesign>();

/** Colour and layout features of a composition, and the boxes its elements' features are measured against. */
export function compositionDesign(c: Compiled, s: CompiledGroup): CompositionDesign {
  const hit = cache.get(s);
  if (hit) return hit;
  const px = c.meta.height / 1080;
  const boxes = s.layers.flatMap((l) => layerBox(c, l) ?? []);
  const f: Record<string, number | string> = {};
  const bg = sceneBackground(c, s);
  if (bg) {
    const o = oklch(bg);
    f['composition.bgLightness'] = round(o.l);
    f['composition.bgChroma'] = round(o.c);
  }
  const colors = s.layers.map((l) => layerColor(c, l)).filter((x): x is string => !!x);
  const all = [...(bg ? [bg] : []), ...colors].map(oklch);
  if (colors.length) {
    f['composition.hues'] = new Set(all.map(hueFamily).filter((x) => x !== 'neutral')).size;
    f['composition.chromaMax'] = round(Math.max(...all.map((o) => o.c)));
  }
  // what the frame shows: the share of a coarse grid any box covers, and where the weight of it sits
  const W = c.meta.width,
    H = c.meta.height;
  if (boxes.length) {
    const GX = 96,
      GY = Math.max(1, Math.round((96 * H) / W));
    let filled = 0,
      mass = 0,
      mx = 0,
      my = 0;
    const bgL = bg ? oklch(bg).l : 1;
    for (let gy = 0; gy < GY; gy++)
      for (let gx = 0; gx < GX; gx++) {
        const cx = ((gx + 0.5) * W) / GX,
          cy = ((gy + 0.5) * H) / GY;
        // the topmost box at this cell decides how heavy it looks: how far its colour is from the background
        let top: Box | undefined;
        for (const b of boxes) if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) top = b;
        if (!top) continue;
        filled++;
        const col = layerColor(c, top.layer);
        const o = col ? oklch(col) : undefined;
        const weight = o ? Math.abs(o.l - bgL) + o.c : 0.5;
        mass += weight;
        mx += weight * cx;
        my += weight * cy;
      }
    f['composition.fill'] = round(filled / (GX * GY));
    if (mass > 0) f['composition.balance'] = round(Math.hypot(mx / mass - W / 2, my / mass - H / 2) / Math.hypot(W / 2, H / 2));
    f['composition.margin'] = round(Math.min(...boxes.map((b) => Math.min(b.x, b.y, W - b.x - b.w, H - b.y - b.h))) / px, 1);
  }
  const sizes = [
    ...new Set(
      s.layers
        .filter((l) => l.type === 'text')
        .map((l) => Math.round((Number(resolve(l.props.fontSize, c.tokens)) * (Number(l.props.scale) || 1)) / px))
        .filter((v) => v > 0),
    ),
  ].sort((a, b) => b - a);
  if (sizes.length) f['composition.typeSizes'] = sizes.length;
  if (sizes.length >= 2) f['composition.typeRatio'] = round(sizes[0] / sizes[1], 2);
  const out = { boxes, composition: f };
  cache.set(s, out);
  return out;
}

/** Colour and layout features of one layer. */
export function layerDesign(c: Compiled, s: CompiledGroup, l: CompiledLayer): Record<string, number | string> {
  const f: Record<string, number | string> = {};
  const px = c.meta.height / 1080;
  const { boxes } = compositionDesign(c, s);
  const col = layerColor(c, l);
  if (col) {
    const o = oklch(col);
    f['color.lightness'] = round(o.l);
    f['color.chroma'] = round(o.c);
    f['color.hue'] = round(o.h, 1);
    f['color.family'] = hueFamily(o);
    const raw = l.type === 'text' ? l.props.color : (l.props.fill ?? l.props.stroke);
    f['color.token'] = typeof raw === 'string' && /^\{.+\}$/.test(raw) ? raw.slice(1, -1) : 'raw';
    const brand = brandColors(c);
    // how far a colour strays from the brand only means something for a colour (a grey text is not off-brand)
    if (brand.length && o.c >= NEUTRAL_CHROMA) {
      f['color.brandDistance'] = round(Math.min(...brand.map((b) => deltaE(col, b))), 1);
      const hues = brand.map(oklch).filter((b) => b.c >= NEUTRAL_CHROMA);
      if (hues.length) f['color.hueOffBrand'] = round(Math.min(...hues.map((b) => hueDistance(o.h, b.h))), 1);
    }
    if (l.type === 'text') {
      const back = behind(c, s, l, boxes);
      if (back) f['color.contrast'] = round(contrastRatio(col, back), 2);
    }
  }
  const me = boxes.find((b) => b.layer === l);
  if (me) {
    const W = c.meta.width,
      H = c.meta.height;
    f['layout.edge'] = round(Math.min(me.x, me.y, W - me.x - me.w, H - me.y - me.h) / px, 1);
    f['layout.area'] = round((me.w * me.h) / (W * H), 4);
    // neighbours: boxes that neither hold this one nor sit inside it (a label on its card is not a neighbour)
    const others = boxes.filter((b) => b !== me && !contains(b, me) && !contains(me, b));
    const apart = others.filter((b) => !overlaps(b, me));
    if (apart.length) f['layout.gap'] = round(Math.min(...apart.map((b) => gapBetween(me, b))) / px, 1);
    // the nearest line it could share with another box: left, centre or right edges, top, middle or bottom
    const lines = (b: Box) => ({ v: [b.x, b.x + b.w / 2, b.x + b.w], h: [b.y, b.y + b.h / 2, b.y + b.h] });
    const mine = lines(me);
    const near = boxes
      .filter((b) => b !== me)
      .flatMap((b) => {
        const o = lines(b);
        return [...mine.v.flatMap((a) => o.v.map((v) => Math.abs(a - v))), ...mine.h.flatMap((a) => o.h.map((v) => Math.abs(a - v)))];
      });
    // the frame's own centre lines count too: a centred headline is aligned
    near.push(Math.abs(me.x + me.w / 2 - W / 2), Math.abs(me.y + me.h / 2 - H / 2));
    f['layout.alignOff'] = round(Math.min(...near) / px, 1);
  }
  return f;
}
