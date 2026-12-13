// A project made for the DOM stage keeps its look when the engine draws it (docs/decisions/colour.md#stage-look). The
// stage blends in sRGB values; the engine blends in linear light, where a dark translucent layer lets through more of
// what is under it: a 22 % black scrim dims white to 224, not the stage's 195. So as a stage project is converted, a dark
// layer's opacity, and the alpha of a dark translucent fill, is raised to what lands where the stage put it.
//
// A layer of colour C and opacity a over a ground G: the stage gives (1 − a)·G + a·C in sRGB values, the engine
// (1 − a′)·lin(G) + a′·lin(C). The a′ that matches depends on G; it is worked out over white (`stageAlpha`), and for a
// black layer it hardly moves with the ground, sRGB's curve being close to a power: up to a 74 % scrim it lands within
// 2 levels of 255 of the stage over an 80 % grey and 4 over a 60 % one, where without it it is off by tens. A light layer is left as it is, and a colour between is compensated by how dark it is, over the same lightness range
// as text (shaders.wgsl `text_coverage`). Only shapes and text that paint their own colour are changed: the opacity
// of a group mixes whatever it holds, and is left as written.
//
// Pure: answers a new tree and never changes the one it was given. Projects written for the engine never pass here.

import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';

/** The elements that paint one colour of their own, and the attribute it is in. */
const PAINT: Record<string, string[]> = {
  Rect: ['fill', 'stroke'],
  Ellipse: ['fill', 'stroke'],
  Polygon: ['fill', 'stroke'],
  Star: ['fill', 'stroke'],
  Path: ['fill', 'stroke'],
  Text: ['color'],
};

/** sRGB's curve, encoded value to light. */
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** A colour's sRGB values and alpha, each 0 to 1, or undefined when it is not one written as hex or rgb(a). */
export function parseColour(s: string): { rgb: [number, number, number]; a: number } | undefined {
  const h = /^#([0-9a-f]{3,8})$/i.exec(s.trim());
  if (h) {
    let x = h[1]!;
    if (x.length === 3 || x.length === 4) x = [...x].map((c) => c + c).join('');
    if (x.length !== 6 && x.length !== 8) return undefined;
    const n = (i: number) => parseInt(x.slice(i, i + 2), 16) / 255;
    return { rgb: [n(0), n(2), n(4)], a: x.length === 8 ? n(6) : 1 };
  }
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s.trim());
  if (!m) return undefined;
  const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { rgb: [+m[1]! / 255, +m[2]! / 255, +m[3]! / 255], a: alpha };
}

/** How dark a colour is, 1 for black to 0 for anything light: 1 − smoothstep over 0.25–0.75 of its encoded luminance. */
export function darkness(rgb: [number, number, number]): number {
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const t = Math.min(1, Math.max(0, (y - 0.25) / 0.5));
  return 1 - t * t * (3 - 2 * t);
}

/** The opacity that, blended in linear light, lands where opacity `a` of a layer of colour `rgb` (sRGB values) landed on
 * the stage, over white: the stage gives a·C + (1 − a) in sRGB values, the engine a′·lin(C) + (1 − a′) in light, so
 * a′ = (1 − lin(a·C + 1 − a)) / (1 − lin(C)), taken over the channels by their weight in luminance. For black that is
 * 1 − lin(1 − a). Mixed with `a` itself by how dark the colour is, so a light layer keeps its opacity. */
export function stageAlpha(a: number, rgb: [number, number, number]): number {
  const dark = darkness(rgb);
  if (!(a > 0 && a < 1) || dark <= 0) return a;
  const W = [0.2126, 0.7152, 0.0722];
  let num = 0,
    den = 0;
  rgb.forEach((c, i) => {
    num += W[i]! * (1 - lin(a * c + 1 - a));
    den += W[i]! * (1 - lin(c));
  });
  const raised = den > 1e-3 ? Math.min(1, Math.max(a, num / den)) : a;
  return a + (raised - a) * dark;
}

const round = (v: number) => String(+v.toFixed(4));

/** An opacity attribute's source with each value raised: a number or a list of keyframes; anything else (a function
 * of time) as it is. */
function raiseOpacity(src: string, rgb: [number, number, number]): string {
  const one = /^\{\s*(-?[\d.]+)\s*\}$/.exec(src);
  if (one) return `{${round(stageAlpha(+one[1]!, rgb))}}`;
  if (!/^\{\s*\[/.test(src)) return src;
  return src.replace(/(\bvalue:\s*)(-?[\d.]+)/g, (_, k: string, v: string) => k + round(stageAlpha(+v, rgb)));
}

/** A translucent colour's source with its alpha raised as its opacity would be, or as it is. */
function raiseFill(src: string, colourOf: (v: string) => string | undefined): string {
  const q = /^"(.*)"$/.exec(src);
  if (!q) return src;
  const c = parseColour(colourOf(q[1]!) ?? q[1]!);
  if (!c || c.a >= 1) return src;
  const a = stageAlpha(c.a, c.rgb);
  if (a === c.a) return src;
  const [r, g, b] = c.rgb.map((v) => Math.round(v * 255));
  return `"rgba(${r}, ${g}, ${b}, ${round(a)})"`;
}

/** The tree with every dark translucent shape and text raised to the stage's look. `colourOf` resolves a token
 * (`{md.sys.color.scrim}`) to the colour it is in this composition's theme. */
export function stageLook(tree: TsxTree, colourOf: (v: string) => string | undefined): TsxTree {
  const visit = (e: TsxEl): TsxEl => {
    const children = e.children.map(visit);
    const paints = PAINT[e.tag];
    if (!paints) return children.some((c, i) => c !== e.children[i]) ? { ...e, children } : e;
    const attrs = { ...e.attrs };
    for (const k of paints) if (attrs[k] !== undefined) attrs[k] = raiseFill(attrs[k], colourOf);
    // the colour that decides how dark the layer is: its fill, or its stroke or text colour when it has none
    const own = paints.map((k) => e.attrs[k]).find((v) => v !== undefined && v !== '"none"' && v !== '"transparent"');
    const q = own && /^"(.*)"$/.exec(own);
    const c = q ? parseColour(colourOf(q[1]!) ?? q[1]!) : undefined;
    if (c && attrs.opacity !== undefined) attrs.opacity = raiseOpacity(attrs.opacity, c.rgb);
    const same = Object.keys(attrs).every((k) => attrs[k] === e.attrs[k]) && children.every((c2, i) => c2 === e.children[i]);
    return same ? e : { ...e, attrs, children };
  };
  return { ...tree, root: tree.root.map(visit) };
}
