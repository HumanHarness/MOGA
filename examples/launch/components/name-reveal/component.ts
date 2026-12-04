// <name-reveal>: a product's name landing like an airport board: every letter spins through a reel of other letters
// and stops on its own, left to right, each a beat after the last; a rule draws under it and the tagline rises.
// The reels are the same every render. Holds with a slow push and leaves together.
import { ARRIVE, DRAW, FADE, LAND, baseCss, clamp, fitPx, h, hash, leaveAt, set, stageAt, text, unitOf, widest, type Ctx } from './launch.ts';

type Props = {
  name: string;
  tagline: string;
  spin: number;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** The glyphs a letter's reel spins through, ending on the letter itself: `n` others first, picked by a hash of the
 * letter's place, upper or lower case to match it. A space spins nothing. */
export function reelOf(ch: string, place: number, n: number): string[] {
  if (/\s/.test(ch)) return [ch];
  const lower = ch !== ch.toUpperCase();
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const g = ABC[Math.floor(hash(place + 1, k + 7) * ABC.length)]!;
    out.push(lower ? g.toLowerCase() : g);
  }
  out.push(ch);
  return out;
}

export default class NameReveal extends HTMLElement {
  private p?: { stage: HTMLElement; line: HTMLElement; reels: HTMLElement[]; rule: HTMLElement; tagMask: HTMLElement; tag: HTMLElement };
  private shown = '';

  build(p: Props) {
    const chars = [...(p.name ?? '')];
    const n = Math.max(2, Math.round(p.spin || 8));
    const reels: HTMLElement[] = [];
    const line = h('div', 'line');
    chars.forEach((ch, i) => {
      const col = h('span', 'col', ...reelOf(ch, i, /\s/.test(ch) ? 0 : n).map((g) => h('span', 'g', g)));
      reels.push(col);
      line.append(h('span', 'cell', col));
    });
    const rule = h('div', 'rule');
    const tag = h('div', 'tag');
    const tagMask = h('div', 'tmask', tag);
    const block = h('div', 'block', line, rule, tagMask);
    const stage = h('div', 'stage', block);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('name-reveal') +
          `
        name-reveal .block { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; }
        name-reveal .line { display: flex; font-weight: 800; letter-spacing: -0.02em; line-height: 1; white-space: pre; }
        name-reveal .cell { display: inline-block; height: 1em; overflow: hidden; }
        name-reveal .col { display: flex; flex-direction: column; }
        name-reveal .g { display: block; height: 1em; text-align: center; }
        name-reveal .cell { display: inline-flex; justify-content: center; }
        name-reveal .rule { height: 0.14em; background: var(--md-sys-color-primary); border-radius: 1em; transform-origin: center; align-self: stretch; }
        name-reveal .tmask { overflow: hidden; padding: 0.04em 0 0.14em; }
        name-reveal .tag { color: var(--md-sys-color-on-surface-variant); font-weight: 500; white-space: nowrap; }
      `,
      ),
      stage,
    );
    this.p = { stage, line, reels, rule, tagMask, tag };
    this.shown = JSON.stringify([p.name, n]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    const n = Math.max(2, Math.round(p.spin || 8));
    if (this.shown !== JSON.stringify([p.name, n])) this.build(p);
    const P = this.p!;
    const W = ctx.width || 1920;
    const u = unitOf(ctx);
    const name = p.name ?? '';
    const px = fitPx(name, P.line, 240 * u, W * 0.8);
    set(P.line, 'fontSize', `${px}px`);
    text(P.tag, p.tagline ?? '');
    set(P.tag, 'fontSize', `${Math.max(28 * u, px * 0.26)}px`);
    set(P.rule, 'fontSize', `${px * 0.3}px`);
    // each cell as wide as its own letter, so the name keeps its spacing while the reels spin wider glyphs through
    const chars = [...name];
    P.reels.forEach((col, i) => set(col.parentElement!, 'width', `${widest([chars[i] ?? ''], P.line, px).toFixed(1)}px`));
    set(P.rule, 'marginTop', `${px * 0.12}px`);
    set(P.tagMask, 'marginTop', `${px * 0.1}px`);
    set(P.tagMask, 'display', p.tagline ? '' : 'none');

    // each reel spins up and stops on its letter, left to right; the spin decelerates hard, like a board's flap
    const s0 = p.start;
    const each = Math.min(0.09, 0.9 / Math.max(1, P.reels.length - 1));
    let last = s0;
    P.reels.forEach((col, i) => {
      const steps = col.children.length - 1;
      const at = s0 + i * each;
      const k = clamp(ctx.ease(LAND, t - at, 0.7 + steps * 0.03));
      last = Math.max(last, at + 0.7 + steps * 0.03);
      // once it stands, only its own letter stays: the reel's other glyphs go
      const still = k >= 1;
      [...col.children].forEach((g, j) => set(g as HTMLElement, 'display', still && j < steps ? 'none' : ''));
      set(col, 'transform', still ? '' : `translateY(${(-k * steps).toFixed(4)}em)`);
      set(col, 'opacity', (t >= at ? 1 : 0).toString());
      // soft while it spins fast
      set(col, 'filter', k > 0 && k < 0.85 ? `blur(${((1 - k) * 0.03 * px).toFixed(2)}px)` : '');
    });
    // the rule draws out from the middle once the letters stand, and the tagline rises
    const r = clamp(ctx.ease(DRAW, t - last + 0.3, 0.7));
    set(P.rule, 'transform', `scaleX(${r.toFixed(4)})`);
    const a = clamp(ctx.ease(ARRIVE, t - last, 0.7));
    set(P.tag, 'transform', `translateY(${((1 - a) * 110).toFixed(2)}%)`);
    set(P.tag, 'opacity', clamp(ctx.ease(FADE, t - last)).toFixed(3));

    const landed = last + 0.7;
    stageAt(P.stage, t, landed, leaveAt(ctx, landed, p.hold), p.exit, p.focus, u, ctx);
  }
}
