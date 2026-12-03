// <boot-readout>: a start-up readout. A `//` heading, then numbered rows printing one after another: an ink index tag,
// a wide English label over its Chinese name, and a large value that decodes from scrambled glyphs into place, a
// hairline drawing out under each row. Rows are `NAME|名称|value` lines. Anchored at the top left.
import {
  baseCss,
  CJK,
  clamp,
  cut,
  decode,
  exitStyle,
  h,
  MECH,
  palette,
  rows,
  set,
  SNAP,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
  weightCss,
  weight,
} from './kit.ts';

type Props = Look & { heading: string; rows: string; step: number; scale: number };

export default class BootReadout extends HTMLElement {
  private p?: { root: HTMLElement; head: HTMLElement; list: HTMLElement };

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) {
      const head = h('div', 'eyebrow head');
      const list = h('div', 'list');
      const root = h('div', 'root', head, list);
      this.replaceChildren(
        h(
          'style',
          '',
          baseCss('boot-readout') +
            `
          boot-readout .root { position: absolute; left: 0; top: 0; right: 0; }
          boot-readout .row { display: grid; position: relative; align-items: start; }
          boot-readout .row .tag { font-weight: ${weightCss('bold')}; font-stretch: 112%; display: grid; place-items: center; }
          boot-readout .row .lab { font-weight: ${weightCss('semibold')}; font-stretch: 125%; letter-spacing: 0.14em; white-space: nowrap; }
          boot-readout .row .lab span { font-family: ${CJK}; letter-spacing: 0; margin-left: 0.9em; font-weight: ${weightCss('medium')}; }
          boot-readout .row .val { font-weight: ${weightCss('bold')}; font-stretch: 112%; white-space: nowrap; line-height: 1.15; }
          boot-readout .row .line { position: absolute; left: 0; right: 0; bottom: 0; height: 1px; transform-origin: 0 0; }
        `,
        ),
        root,
      );
      this.p = { root, head, list };
    }
    useFont(ctx);
    const q = this.p;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const f = ctx.frame;
    set(q.root, 'color', c.ink);
    text(
      q.head,
      decode(
        p.heading ?? '',
        step(t, 0, 0.36, (x) => x),
        f,
        3,
      ),
    );
    set(q.head, 'fontSize', font(ctx, 'label', k));
    set(q.head, 'marginBottom', px(26));
    const rs = rows(p.rows ?? '');
    if (q.list.childElementCount !== rs.length)
      q.list.replaceChildren(...rs.map(() => h('div', 'row', h('div', 'tag'), h('div', '', h('div', 'lab'), h('div', 'val')), h('i', 'line'))));
    const every = p.step ?? 0.9;
    rs.forEach(([lab, cn, val], i) => {
      const row = q.list.children[i] as HTMLElement;
      const [tag, box, line] = [...row.children] as HTMLElement[];
      const [l, v] = [...box!.children] as HTMLElement[];
      const at = 0.3 + i * every;
      const kr = step(t, at, 0.32, SNAP);
      set(row, 'gridTemplateColumns', `${(62 * k).toFixed(1)}px 1fr`);
      set(row, 'padding', `${px(14)} 0 ${px(14)} 0`);
      set(row, 'opacity', clamp(kr * 2).toFixed(3));
      text(tag!, String(i + 1).padStart(2, '0'));
      set(tag!, 'width', px(32));
      set(tag!, 'height', px(20));
      set(tag!, 'marginTop', px(4));
      set(tag!, 'fontSize', font(ctx, 'micro', k));
      set(tag!, 'background', c.tagBg);
      set(tag!, 'color', c.tagFg);
      set(tag!, 'clipPath', cut(32 * k, 20 * k, { br: 6 * k }));
      if (l!.childElementCount === 0) l!.append(document.createTextNode(''), h('span'));
      l!.firstChild!.textContent = decode(
        (lab ?? '').toUpperCase(),
        step(t, at, 0.3, (x) => x),
        f,
        11 + i,
      );
      text(l!.lastChild as HTMLElement, cn ?? '');
      set(l!, 'fontSize', font(ctx, 'label', k));
      set(l!, 'color', c.ink2);
      // the value: scrambled glyphs settling left to right
      const isCjk = /[一-鿿]/.test(val ?? '');
      text(
        v!,
        isCjk
          ? (val ?? '')
          : decode(
              val ?? '',
              step(t, at + 0.1, 0.6, (x) => x),
              f,
              21 + i,
            ),
      );
      set(v!, 'fontFamily', isCjk ? CJK : '');
      set(v!, 'fontWeight', String(weight(ctx, isCjk ? 'black' : 'bold')));
      set(v!, 'fontSize', font(ctx, 'title', k * 0.8));
      set(v!, 'marginTop', px(4));
      if (isCjk) set(v!, 'clipPath', `inset(-10% ${((1 - step(t, at + 0.1, 0.4, MECH)) * 100).toFixed(2)}% -10% 0)`);
      set(line!, 'background', c.rule);
      set(line!, 'transform', `scaleX(${step(t, at + 0.05, 0.42, MECH).toFixed(4)})`);
    });
    exitStyle(q.root, t, ctx, p.exit);
  }
}
