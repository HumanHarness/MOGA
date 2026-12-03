// <section-head>: the name of a section or a rule, as a development manual prints it. A huge wide number (its digits
// rolling up into place one after another), a `//` eyebrow, a wide upper-case English title over a bold Chinese one,
// and a line of body text; any part can be left empty. `mark` lays the accent behind a few words of the Chinese title
// or the body, wiping in once the words have landed. Three layouts: stack (number above the words, for a rule), side
// (number to the left, words beside it, for a chapter) and text (no number). Anchored at the top left of its box.
import {
  baseCss,
  CJK,
  decode,
  exitStyle,
  font,
  h,
  MECH,
  palette,
  set,
  splitMark,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  weightVars,
  weightCss,
  weight,
} from './kit.ts';

type Props = Look & {
  number: string;
  eyebrow: string;
  title: string;
  cn: string;
  body: string;
  mark: string;
  layout: 'stack' | 'side' | 'text';
  scale: number;
  bodyStyle: 'plain' | 'bold';
  outline: boolean;
  entrance: 'roll' | 'fill';
};

export default class SectionHead extends HTMLElement {
  private p?: {
    root: HTMLElement;
    num: HTMLElement;
    fill: HTMLElement;
    numBox: HTMLElement;
    words: HTMLElement;
    eyebrow: HTMLElement;
    title: HTMLElement;
    cn: HTMLElement;
    cnA: HTMLElement;
    cnM: HTMLElement;
    cnB: HTMLElement;
    body: HTMLElement;
    bA: HTMLElement;
    bM: HTMLElement;
    bB: HTMLElement;
  };

  build() {
    const cnA = h('span'),
      cnM = h('span', 'mark'),
      cnB = h('span');
    const bA = h('span'),
      bM = h('span', 'mark'),
      bB = h('span');
    const eyebrow = h('div', 'eyebrow');
    const title = h('div', 'title');
    const cn = h('div', 'cn cjk', cnA, cnM, cnB);
    const body = h('div', 'body cjk', bA, bM, bB);
    const num = h('div', 'number num');
    const fill = h('div', 'number num fill');
    const numBox = h('div', 'numbox', num, fill);
    const words = h('div', 'words', eyebrow, title, cn, body);
    const root = h('div', 'root', numBox, words);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('section-head') +
          `
        section-head .root { position: absolute; left: 0; top: 0; display: flex; }
        section-head .number { font-weight: ${weightCss('heavy')}; font-stretch: 125%; line-height: 0.8; display: flex; overflow: hidden; padding: 0.04em 0; }
        section-head .number span { display: inline-block; will-change: transform; }
        section-head .numbox { position: relative; }
        section-head .fill { position: absolute; left: 0; top: 0; }
        section-head .words { display: flex; flex-direction: column; }
        section-head .title { font-weight: ${weightCss('bold')}; font-stretch: 125%; letter-spacing: 0.02em; white-space: nowrap; line-height: 1.1; }
        section-head .cn { font-weight: ${weightCss('black')}; white-space: pre; line-height: 1.18; }
        section-head .body { white-space: pre-line; line-height: 1.6; }
        section-head .mark { background-repeat: no-repeat; background-position: 0 0; padding: 0 0.06em; margin: 0 -0.06em; }
      `,
      ),
      root,
    );
    this.p = { root, num, fill, numBox, words, eyebrow, title, cn, cnA, cnM, cnB, body, bA, bM, bB };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const layout = p.layout || 'stack';
    const f = ctx.frame;

    set(q.root, 'flexDirection', layout === 'side' ? 'row' : 'column');
    set(q.root, 'alignItems', layout === 'side' ? 'center' : 'flex-start');
    set(q.root, 'gap', px(layout === 'side' ? 64 : 40));
    set(q.root, 'color', c.ink);

    // the number: each digit rolls up out of a slot, 45 ms apart (roll); or it is drawn hollow, then filled from the
    // bottom like a gauge while the words come in (fill, a chapter's opening)
    const digits = [...String(p.number ?? '')];
    const showNum = layout !== 'text' && digits.length > 0;
    set(q.numBox, 'display', showNum ? 'block' : 'none');
    if (showNum) {
      const fillIn = p.entrance === 'fill';
      const size = font(ctx, layout === 'side' ? 'hero' : 'display', k);
      for (const e of [q.num, q.fill]) {
        if (e.childElementCount !== digits.length) e.replaceChildren(...digits.map(() => h('span')));
        set(e, 'fontSize', size);
        [...e.children].forEach((d, i) => text(d, digits[i]!));
      }
      const outline = p.outline === true || fillIn;
      set(q.num, 'color', outline ? 'transparent' : c.ink);
      set(q.num, 'webkitTextStroke', outline ? `${(3 * k).toFixed(2)}px ${c.ink}` : '0');
      set(q.fill, 'display', fillIn ? 'flex' : 'none');
      if (fillIn) {
        set(q.fill, 'color', c.ink);
        const kf = step(t, 0.35, 0.5, MECH);
        set(q.fill, 'clipPath', `inset(${((1 - kf) * 100).toFixed(2)}% 0 0 0)`);
        set(q.num, 'clipPath', `inset(0 ${((1 - step(t, 0, 0.3, MECH)) * 100).toFixed(2)}% 0 0)`);
        [...q.num.children].forEach((e) => set(e as HTMLElement, 'transform', 'none'));
      } else {
        set(q.num, 'clipPath', 'none');
        [...q.num.children].forEach((e, i) => {
          const y = 1 - step(t, i * 0.045, 0.42, MECH);
          set(e as HTMLElement, 'transform', `translateY(${(y * 105).toFixed(2)}%)`);
        });
      }
    }

    const eyebrow = p.eyebrow ?? '';
    set(q.eyebrow, 'display', eyebrow ? 'block' : 'none');
    set(q.eyebrow, 'fontSize', font(ctx, 'label', k));
    set(q.eyebrow, 'marginBottom', px(layout === 'text' ? 10 : 12));
    set(q.eyebrow, 'color', c.ink);
    text(
      q.eyebrow,
      decode(
        eyebrow,
        step(t, 0.1, 0.36, (x) => x),
        f,
        11,
      ),
    );

    const title = p.title ?? '';
    set(q.title, 'display', title ? 'block' : 'none');
    set(q.title, 'fontSize', font(ctx, layout === 'stack' ? 'caption' : 'lead', k));
    set(q.title, 'marginBottom', px(layout === 'side' ? 8 : 6));
    text(
      q.title,
      decode(
        title,
        step(t, 0.16, 0.36, (x) => x),
        f,
        13,
      ),
    );

    // the Chinese title wipes in from the left, mechanically
    const cn = p.cn ?? '';
    set(q.cn, 'display', cn ? 'block' : 'none');
    set(q.cn, 'fontFamily', CJK);
    set(q.cn, 'fontSize', font(ctx, layout === 'text' ? 'headline' : 'title', k));
    const kc = step(t, 0.22, 0.34, MECH);
    set(q.cn, 'clipPath', kc < 1 ? `inset(-5% ${((1 - kc) * 100).toFixed(2)}% -5% 0)` : 'none');
    set(q.cn, 'transform', `translateX(${((1 - kc) * -18 * k).toFixed(2)}px)`);

    const body = p.body ?? '';
    const bold = p.bodyStyle === 'bold';
    set(q.body, 'display', body ? 'block' : 'none');
    set(q.body, 'fontSize', font(ctx, bold ? 'lead' : 'body', k));
    set(q.body, 'fontWeight', String(weight(ctx, bold ? 'heavy' : 'regular')));
    set(q.body, 'color', bold ? c.ink : c.ink2);
    set(q.body, 'marginTop', px(bold ? 4 : layout === 'side' ? 22 : 30));
    const kb = step(t, 0.34, 0.4);
    set(q.body, 'opacity', kb.toFixed(3));
    set(q.body, 'transform', `translateY(${((1 - kb) * 8 * k).toFixed(2)}px)`);

    // the mark: on the Chinese title if it holds the words, else on the body
    const mark = p.mark ?? '';
    const inCn = !!mark && cn.includes(mark);
    const [a1, m1, b1] = splitMark(cn, inCn ? mark : '');
    const [a2, m2, b2] = splitMark(body, inCn ? '' : mark);
    text(q.cnA, a1);
    text(q.cnM, m1);
    text(q.cnB, b1);
    text(q.bA, a2);
    text(q.bM, m2);
    text(q.bB, b2);
    const km = step(t, 0.55, 0.45, MECH);
    for (const e of [q.cnM, q.bM]) {
      set(e, 'backgroundImage', `linear-gradient(${c.signal}, ${c.signal})`);
      set(e, 'backgroundSize', `${(km * 100).toFixed(2)}% 100%`);
      set(e, 'color', km > 0.5 ? c.onSignal : 'inherit');
      set(e, 'display', e.textContent ? 'inline' : 'none');
    }
    exitStyle(q.root, t, ctx, p.exit);
  }
}
