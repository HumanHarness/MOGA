// <ink-reveal>: ink blooms across the frame. Drops land one after another (seeded, so every render matches), spread and
// run together like ink in water (a gooey blur-and-threshold filter joins them) until the frame is one colour; the
// cut happens under it, then the ink is eaten away by blooms of the new shot, which run together the same way.
import { COVER, REVEAL, attr, baseCss, clamp, h, hash, paletteOf, phase, roleVar, set, svg, type Ctx } from './cover.ts';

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

let uid = 0;

export default class InkReveal extends HTMLElement {
  private p?: {
    root: SVGElement;
    ink: SVGElement;
    inkDrops: SVGElement[];
    holeDrops: SVGElement[];
    mask: SVGElement;
    base: SVGElement;
    key: string;
    blur: SVGElement[];
  };

  build(n: number, key: string) {
    const id = `ink${++uid}`;
    const root = svg('svg', { preserveAspectRatio: 'none' });
    const defs = svg('defs');
    // goo: blur the drops together, then cut the blurred alpha back to a hard edge
    const goo = svg('filter', { id: `${id}-goo`, x: '-20%', y: '-20%', width: '140%', height: '140%' });
    const b1 = svg('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 24 });
    goo.append(b1, svg('feColorMatrix', { values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 64 -30' }));
    const goo2 = goo.cloneNode(true) as SVGElement;
    goo2.setAttribute('id', `${id}-goo2`);
    const mask = svg('mask', { id: `${id}-mask`, maskUnits: 'userSpaceOnUse' });
    const base = svg('rect', { fill: 'white' });
    const holes = svg('g', { filter: `url(#${id}-goo2)` });
    const holeDrops = Array.from({ length: n }, () => svg('circle', { fill: 'black' }));
    holes.append(...holeDrops);
    mask.append(base, holes);
    defs.append(goo, goo2, mask);
    const ink = svg('g', { filter: `url(#${id}-goo)`, mask: `url(#${id}-mask)` });
    const inkDrops = Array.from({ length: n }, () => svg('circle'));
    ink.append(...inkDrops);
    root.append(defs, ink);
    this.replaceChildren(h('style', '', baseCss('ink-reveal') + `ink-reveal svg { width: 100%; height: 100%; }`), root);
    this.p = { root, ink, inkDrops, holeDrops, mask, base, key, blur: [b1, goo2.firstChild as SVGElement] };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    const n = Math.round(clamp(p.drops || 9, 3, 24));
    const key = `${n}`;
    if (this.p?.key !== key) this.build(n, key);
    const { root, inkDrops, holeDrops, base, blur } = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    attr(root, 'viewBox', `0 0 ${W} ${H}`);
    for (const k of ['width', 'height']) attr(base, k, String(k === 'width' ? W : H));
    for (const b of blur) attr(b, 'stdDeviation', ((24 * H) / 1080).toFixed(1));
    const [main] = paletteOf(p.palette);
    const drops = dropsOf(n, Math.round(p.seed ?? 7));
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.06, p.progress ?? -1);
    const diag = Math.hypot(W, H);
    // every drop must reach the far corner by the end, wherever it landed; the first, largest drop leads
    drops.forEach((d, i) => {
      const reach = Math.hypot(Math.max(d.x, 1 - d.x) * W, Math.max(d.y, 1 - d.y) * H) * 1.08;
      const grow = (q: number, e: unknown) => ctx.ease(e, clamp((q - d.at) / (1 - d.at)), 1);
      const ri = Math.min(reach, grow(cover, COVER) * diag * 0.55 * d.size + (cover >= 1 ? reach : 0));
      const ro = Math.min(reach, grow(reveal, REVEAL) * diag * 0.55 * d.size + (reveal >= 1 ? reach : 0));
      for (const [c, r] of [
        [inkDrops[i]!, ri],
        [holeDrops[i]!, ro],
      ] as const) {
        attr(c, 'cx', (d.x * W).toFixed(1));
        attr(c, 'cy', (d.y * H).toFixed(1));
        attr(c, 'r', Math.max(0, r).toFixed(1));
      }
      set(inkDrops[i]!, 'fill', roleVar(main!));
    });
  }
}
