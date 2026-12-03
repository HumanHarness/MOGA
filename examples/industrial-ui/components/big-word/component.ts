// <big-word>: one word as large as the frame allows, in the widest, heaviest cut: its letters slam in from the right
// one after another and stop hard, the last ones drawn hollow. A short Chinese line under it, an index at its top right
// and a row of segments filling one by one under everything (keyframe `progress`, or leave it at -1 to fill over the
// element's time). Fills its box; put it on a dark film for the strongest look.
import {
  baseCss,
  CJK,
  clamp,
  decode,
  exitStyle,
  h,
  MECH,
  palette,
  set,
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

type Props = Look & { word: string; hollow: number; cn: string; index: string; segments: number; progress: number; size: number };

export default class BigWord extends HTMLElement {
  private p?: { root: HTMLElement; word: HTMLElement; cn: HTMLElement; index: HTMLElement; segs: HTMLElement };

  build() {
    const word = h('div', 'word');
    const cn = h('div', 'cn');
    const index = h('div', 'index num');
    const segs = h('div', 'segs');
    const root = h('div', 'root', index, word, cn, segs);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('big-word') +
          `
        big-word .root { position: absolute; inset: 0; }
        big-word .word { position: absolute; left: 0; display: flex; font-weight: ${weightCss('black')}; font-stretch: 125%; line-height: 0.8; white-space: nowrap; }
        big-word .word span { display: inline-block; white-space: pre; }
        big-word .cn { position: absolute; left: 0; font-family: ${CJK}; font-weight: ${weightCss('black')}; white-space: nowrap; }
        big-word .index { position: absolute; right: 0; top: 0; font-weight: ${weightCss('heavy')}; }
        big-word .segs { position: absolute; left: 0; right: 0; bottom: 0; display: flex; }
        big-word .segs i { display: block; flex: 1; position: relative; }
        big-word .segs i b { position: absolute; inset: 0; transform-origin: 0 0; display: block; }
      `,
      ),
      root,
    );
    this.p = { root, word, cn, index, segs };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const W = ctx.width || 1600,
      H = ctx.height || 600;
    const size = p.size ?? 260;
    const u = size / 260;
    const f = ctx.frame;
    set(q.root, 'color', c.ink);
    const letters = [...String(p.word ?? '')];
    if (q.word.childElementCount !== letters.length) q.word.replaceChildren(...letters.map(() => h('span')));
    set(q.word, 'fontSize', `${size}px`);
    set(q.word, 'top', `${H * 0.18}px`);
    const hollowFrom = letters.length - Math.max(0, Math.round(p.hollow ?? 1));
    letters.forEach((ch, i) => {
      const e = q.word.children[i] as HTMLElement;
      text(e, ch);
      const k = step(t, i * 0.045, 0.36, MECH);
      set(e, 'transform', `translateX(${((1 - k) * 0.9 * W).toFixed(1)}px)`);
      const hollow = i >= hollowFrom;
      set(e, 'color', hollow ? 'transparent' : c.ink);
      set(e, 'webkitTextStroke', hollow ? `${(3 * u).toFixed(2)}px ${c.ink}` : '0');
    });
    text(q.cn, p.cn ?? '');
    set(q.cn, 'top', `${H * 0.18 + size * 0.98}px`);
    set(q.cn, 'fontSize', font(ctx, 'lead', u));
    const kc = step(t, 0.35, 0.34, MECH);
    set(q.cn, 'clipPath', `inset(-5% ${((1 - kc) * 100).toFixed(2)}% -5% 0)`);
    text(
      q.index,
      decode(
        p.index ?? '',
        step(t, 0.2, 0.36, (x) => x),
        f,
        3,
      ),
    );
    set(q.index, 'fontSize', font(ctx, 'caption', u));

    const n = Math.max(1, Math.round(p.segments ?? 8));
    if (q.segs.childElementCount !== n) q.segs.replaceChildren(...Array.from({ length: n }, () => h('i', '', h('b'))));
    set(q.segs, 'gap', `${(10 * u).toFixed(2)}px`);
    set(q.segs, 'height', `${(8 * u).toFixed(2)}px`);
    const D = Number.isFinite(ctx.duration) && ctx.duration > 0 ? ctx.duration : 3;
    const pr = (p.progress ?? -1) < 0 ? clamp((t - 0.4) / Math.max(0.5, D - 0.9)) : clamp(p.progress);
    [...q.segs.children].forEach((e, i) => {
      const el = e as HTMLElement;
      set(el, 'boxShadow', `inset 0 0 0 ${Math.max(1, u).toFixed(2)}px ${c.ink}`);
      const fill = clamp(pr * n - i);
      set(el.firstChild as HTMLElement, 'background', c.ink);
      set(el.firstChild as HTMLElement, 'transform', `scaleX(${MECH(fill).toFixed(4)})`);
    });
    exitStyle(q.root, t, ctx, p.exit);
  }
}
