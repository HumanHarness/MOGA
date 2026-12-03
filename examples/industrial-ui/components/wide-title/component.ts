// <wide-title>: a wordmark. A first line in a heavy, very wide face whose letters rise into place one after another, a
// second line drawn hollow that wipes in behind it, and under them a Chinese title on the accent (or a part of it),
// with a small note beside it. With `frame` on, a hairline frame with two corners cut off closes round the wordmark,
// with a hatched shadow, and `meta` lines (label|value) print at its top right. `url` and `credits` add the lines an end
// card needs. Anchored at the top left of its box.
import {
  attr,
  baseCss,
  CJK,
  decode,
  exitStyle,
  h,
  hatch,
  MECH,
  palette,
  rows,
  s,
  set,
  splitMark,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
  weightCss,
} from './kit.ts';

type Props = Look & {
  line1: string;
  line2: string;
  sub: string;
  mark: string;
  noteEyebrow: string;
  note: string;
  frame: boolean;
  frameAt: number;
  meta: string;
  url: string;
  credits: string;
  scale: number;
};

export default class WideTitle extends HTMLElement {
  private p?: {
    root: HTMLElement;
    l1: HTMLElement;
    l2: HTMLElement;
    subRow: HTMLElement;
    sub: HTMLElement;
    sA: HTMLElement;
    sM: HTMLElement;
    sB: HTMLElement;
    note: HTMLElement;
    noteE: HTMLElement;
    noteT: HTMLElement;
    url: HTMLElement;
    credits: HTMLElement;
    shadow: HTMLElement;
    svg: SVGElement;
    path: SVGElement;
    meta: HTMLElement;
  };

  build() {
    const l1 = h('div', 'l1');
    const l2 = h('div', 'l2');
    const sA = h('span'),
      sM = h('span', 'mark'),
      sB = h('span');
    const sub = h('div', 'sub cjk', sA, sM, sB);
    const noteE = h('div', 'eyebrow');
    const noteT = h('div', 'cjk');
    const note = h('div', 'note', noteE, noteT);
    const subRow = h('div', 'subrow', sub, note);
    const url = h('div', 'url');
    const credits = h('div', 'credits cjk');
    const shadow = h('div', 'shadow');
    const path = s('path', { fill: 'none' });
    const svg = s('svg', { class: 'frame' }, path);
    const meta = h('div', 'meta num');
    const root = h('div', 'root', shadow, svg as unknown as HTMLElement, meta, h('div', 'stack', l1, l2, subRow, url, credits));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('wide-title') +
          `
        wide-title .root { position: absolute; left: 0; top: 0; }
        wide-title .stack { position: relative; display: flex; flex-direction: column; align-items: flex-start; }
        wide-title .l1, wide-title .l2 { font-weight: ${weightCss('heavy')}; font-stretch: 125%; line-height: 0.92; white-space: nowrap; letter-spacing: 0.01em; display: flex; overflow: hidden; padding-bottom: 0.02em; }
        wide-title .l1 span { display: inline-block; white-space: pre; }
        wide-title .l2 { color: transparent; font-weight: ${weightCss('bold')}; }
        wide-title .subrow { display: flex; align-items: center; }
        wide-title .sub { font-weight: ${weightCss('black')}; white-space: nowrap; }
        wide-title .mark { background-repeat: no-repeat; padding: 0 0.08em; margin: 0 -0.08em; }
        wide-title .note { line-height: 1.5; }
        wide-title .note .cjk { white-space: pre-line; }
        wide-title .url { font-weight: ${weightCss('bold')}; font-stretch: 100%; white-space: nowrap; }
        wide-title .credits { white-space: pre-line; line-height: 1.6; }
        wide-title svg.frame { position: absolute; left: 0; top: 0; overflow: visible; }
        wide-title .shadow, wide-title .meta { position: absolute; }
        wide-title .meta { display: grid; grid-template-columns: auto auto; column-gap: 2.6em; row-gap: 0.4em; text-align: right; font-weight: ${weightCss('semibold')}; letter-spacing: 0.1em; }
      `,
      ),
      root,
    );
    this.p = { root, l1, l2, subRow, sub, sA, sM, sB, note, noteE, noteT, url, credits, shadow, svg, path, meta };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const f = ctx.frame;
    set(q.root, 'color', c.ink);

    // line one: letters rise out of a slot, 38 ms apart
    const l1 = [...String(p.line1 ?? '')];
    if (q.l1.childElementCount !== l1.length) q.l1.replaceChildren(...l1.map(() => h('span')));
    set(q.l1, 'fontSize', font(ctx, 'display', k * 0.8));
    [...q.l1.children].forEach((e, i) => {
      text(e, l1[i]!);
      const y = 1 - step(t, i * 0.038, 0.36, MECH);
      set(e as HTMLElement, 'transform', `translateY(${(y * 104).toFixed(2)}%)`);
    });
    // line two: hollow, wiping in behind
    text(q.l2, p.line2 ?? '');
    set(q.l2, 'display', p.line2 ? 'flex' : 'none');
    set(q.l2, 'fontSize', font(ctx, 'display', k * 0.62));
    set(q.l2, 'webkitTextStroke', `${(2.4 * k).toFixed(2)}px ${c.ink}`);
    set(q.l2, 'marginTop', px(4));
    const k2 = step(t, 0.22, 0.46, MECH);
    set(q.l2, 'clipPath', k2 < 1 ? `inset(0 ${((1 - k2) * 100).toFixed(2)}% 0 0)` : 'none');

    // the Chinese title on the accent
    const sub = p.sub ?? '';
    const [a, m, b] = splitMark(sub, p.mark === undefined || p.mark === '' ? sub : p.mark);
    text(q.sA, a);
    text(q.sM, m);
    text(q.sB, b);
    set(q.subRow, 'display', sub || p.note ? 'flex' : 'none');
    set(q.subRow, 'marginTop', px(34));
    set(q.subRow, 'gap', px(28));
    set(q.sub, 'fontFamily', CJK);
    set(q.sub, 'fontSize', font(ctx, 'title', k * 0.66));
    const ks = step(t, 0.5, 0.45, MECH);
    set(q.sM, 'backgroundImage', `linear-gradient(${c.signal}, ${c.signal})`);
    set(q.sM, 'backgroundSize', `${(ks * 100).toFixed(2)}% 100%`);
    set(q.sM, 'color', ks > 0.45 ? c.onSignal : c.ink);
    set(q.sub, 'opacity', step(t, 0.42, 0.2).toFixed(3));

    set(q.note, 'display', p.note ? 'block' : 'none');
    text(
      q.noteE,
      decode(
        p.noteEyebrow ?? '',
        step(t, 0.7, 0.36, (x) => x),
        f,
        17,
      ),
    );
    set(q.noteE, 'fontSize', font(ctx, 'label', k));
    set(q.noteE, 'color', c.ink2);
    text(q.noteT, p.note ?? '');
    set(q.noteT, 'fontSize', font(ctx, 'caption', k));
    set(q.noteT, 'color', c.ink2);
    set(q.note, 'opacity', step(t, 0.72, 0.4).toFixed(3));

    set(q.url, 'display', p.url ? 'block' : 'none');
    text(
      q.url,
      decode(
        p.url ?? '',
        step(t, 0.8, 0.4, (x) => x),
        f,
        19,
      ),
    );
    set(q.url, 'fontSize', font(ctx, 'body', k));
    set(q.url, 'marginTop', px(30));
    set(q.credits, 'display', p.credits ? 'block' : 'none');
    text(q.credits, p.credits ?? '');
    set(q.credits, 'fontSize', font(ctx, 'label', k));
    set(q.credits, 'color', c.ink2);
    set(q.credits, 'marginTop', px(18));
    set(q.credits, 'opacity', step(t, 1, 0.4).toFixed(3));

    // the frame: four hairlines closing round the wordmark, two corners cut, a hatched shadow under it
    const on = p.frame === true;
    const pad = 44 * k;
    const stack = q.l1.parentElement!;
    const W = stack.offsetWidth + pad * 2 + 260 * k;
    const H = stack.offsetHeight + pad * 2;
    const kf = on ? step(t, p.frameAt ?? 1.2, 0.6, MECH) : 0;
    set(stack, 'transform', `translate(${on ? pad : 0}px, ${on ? pad : 0}px)`);
    set(q.svg, 'display', on ? 'block' : 'none');
    set(q.shadow, 'display', on ? 'block' : 'none');
    set(q.meta, 'display', on && p.meta ? 'grid' : 'none');
    if (on) {
      const cc = 52 * k;
      attr(q.svg, 'width', W);
      attr(q.svg, 'height', H);
      attr(q.path, 'd', `M${cc} 0H${W - 0}V${H - cc}L${W - cc} ${H}H0V${cc}Z`);
      const len = 2 * (W + H);
      attr(q.path, 'stroke', c.ink);
      attr(q.path, 'stroke-width', (1.5 * k).toFixed(2));
      attr(q.path, 'stroke-dasharray', `${(len * kf).toFixed(1)} ${len}`);
      set(q.shadow, 'left', px(16));
      set(q.shadow, 'top', px(16));
      set(q.shadow, 'width', `${W}px`);
      set(q.shadow, 'height', `${H}px`);
      set(q.shadow, 'zIndex', '-1');
      set(q.shadow, 'background', hatch(c.ink, k));
      set(q.shadow, 'clipPath', `polygon(${W - 16 * k}px 0, ${W}px 0, ${W}px ${H}px, 0 ${H}px, 0 ${H - 16 * k}px, ${W - 16 * k}px ${H - 16 * k}px)`);
      set(q.shadow, 'opacity', step(t, (p.frameAt ?? 1.2) + 0.4, 0.3).toFixed(3));
      const ms = rows(p.meta ?? '');
      if (q.meta.childElementCount !== ms.length * 2) q.meta.replaceChildren(...ms.flatMap(() => [h('span'), h('b')]));
      ms.forEach(([l, v], i) => {
        const kk = step(t, (p.frameAt ?? 1.2) + 0.3 + i * 0.1, 0.36, (x) => x);
        text(q.meta.children[i * 2]!, decode((l ?? '').toUpperCase(), kk, f, 23 + i));
        text(q.meta.children[i * 2 + 1]!, decode(v ?? '', kk, f, 29 + i));
      });
      set(q.meta, 'right', `${-(W - (W - 0)) + 36 * k}px`);
      set(q.meta, 'left', `${W - 36 * k - 240 * k}px`);
      set(q.meta, 'top', px(36));
      set(q.meta, 'width', px(240));
      set(q.meta, 'fontSize', font(ctx, 'label', k));
      set(q.meta, 'color', c.ink2);
    }
    exitStyle(q.root, t, ctx, p.exit);
  }
}
