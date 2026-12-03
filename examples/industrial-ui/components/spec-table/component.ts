// <spec-table>: numbered rows divided by hairlines, the way a manual lists specifications: an ink index tag, then the
// row's columns (a wide English label, a bold Chinese name, values or a note). Rows step in one after another; the
// current row's tag is filled with the accent (keyframe `active` to move it). Rows are `WEB|网页|直接引用样式表` lines;
// a first row starting with `#` is a header. Anchored at the top left; the table fills the box's width.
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
} from './kit.ts';

type Props = Look & { rows: string; columns: string; active: number; step: number; rowHeight: number; scale: number; numbered: boolean };

export default class SpecTable extends HTMLElement {
  private root?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.root) {
      this.root = h('div', 'root');
      this.replaceChildren(
        h(
          'style',
          '',
          baseCss('spec-table') +
            `
          spec-table .root { position: absolute; left: 0; top: 0; right: 0; }
          spec-table .row { display: grid; align-items: center; position: relative; }
          spec-table .row .tag { font-weight: ${weightCss('bold')}; font-stretch: 112%; display: grid; place-items: center; }
          spec-table .row .c { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          spec-table .row .c.en { font-weight: ${weightCss('bold')}; font-stretch: 125%; letter-spacing: 0.1em; text-transform: uppercase; }
          spec-table .row .c.cn { font-family: ${CJK}; font-weight: ${weightCss('heavy')}; }
          spec-table .row .c.v { font-weight: ${weightCss('medium')}; }
          spec-table .row .line { position: absolute; left: 0; right: 0; bottom: 0; height: 1px; transform-origin: 0 0; }
          spec-table .row.head .c { font-weight: ${weightCss('semibold')}; font-stretch: 125%; letter-spacing: 0.14em; }
        `,
        ),
        this.root,
      );
    }
    useFont(ctx);
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const f = ctx.frame;
    const all = rows(p.rows ?? '');
    const head = all[0]?.[0]?.startsWith('#') ? all[0].map((x, i) => (i === 0 ? x.slice(1).trim() : x)) : null;
    const rs = head ? all.slice(1) : all;
    const nc = Math.max(1, ...all.map((r) => r.length));
    const numbered = p.numbered !== false;
    const cols = (p.columns || '').trim() || `${Array.from({ length: nc }, (_, i) => (i === nc - 1 ? '2fr' : '1fr')).join(' ')}`;
    const tmpl = `${numbered ? `${(64 * k).toFixed(1)}px ` : ''}${cols}`;
    const lines = [...(head ? [head] : []), ...rs];
    if (this.root.childElementCount !== lines.length)
      this.root.replaceChildren(
        ...lines.map((_, i) =>
          h('div', head && i === 0 ? 'row head' : 'row', h('div', 'tag'), ...Array.from({ length: nc }, () => h('div', 'c')), h('i', 'line')),
        ),
      );
    const every = p.step ?? 0.1;
    const act = p.active ?? -1;
    lines.forEach((r, i) => {
      const row = this.root!.children[i] as HTMLElement;
      const isHead = !!head && i === 0;
      const ri = head ? i - 1 : i;
      const at = isHead ? 0 : 0.1 + ri * every;
      const kr = step(t, at, 0.32, SNAP);
      set(row, 'gridTemplateColumns', tmpl);
      set(row, 'columnGap', px(24));
      set(row, 'height', px(isHead ? 44 : (p.rowHeight ?? 64)));
      set(row, 'opacity', clamp(kr * 1.6).toFixed(3));
      set(row, 'transform', `translateX(${((1 - kr) * -12 * k).toFixed(2)}px)`);
      set(row, 'color', c.ink);
      const [tag, ...rest] = [...row.children] as HTMLElement[];
      const line = rest.pop()!;
      set(tag!, 'display', numbered ? 'grid' : 'none');
      if (numbered) {
        const on = !isHead && clamp(1 - Math.abs(act - ri)) > 0.5;
        text(tag!, isHead ? '' : String(ri + 1).padStart(2, '0'));
        set(tag!, 'width', px(40));
        set(tag!, 'height', px(24));
        set(tag!, 'fontSize', font(ctx, 'micro', k));
        set(tag!, 'background', isHead ? 'transparent' : on ? c.signal : c.tagBg);
        set(tag!, 'color', on ? c.onSignal : c.tagFg);
        set(tag!, 'clipPath', cut(40 * k, 24 * k, { br: 7 * k }));
      }
      rest.forEach((e, j) => {
        const v = r[j] ?? '';
        const kind = isHead ? 'v' : /[一-鿿]/.test(v) && v.length <= 8 ? 'cn' : /^[A-Z][A-Z0-9 /&.+-]*$/.test(v) ? 'en' : 'v';
        const cls = `c ${kind}`;
        if (e.className !== cls) e.className = cls;
        set(e, 'fontSize', font(ctx, isHead ? 'label' : kind === 'cn' ? 'body' : 'label', k));
        set(e, 'color', isHead || kind === 'v' ? c.ink2 : c.ink);
        text(
          e,
          kind === 'cn'
            ? v
            : decode(
                v,
                step(t, at + 0.05 + j * 0.038, 0.36, (x) => x),
                f,
                31 + i * 7 + j,
              ),
        );
      });
      set(line, 'background', isHead ? c.ink : c.rule);
      set(line, 'height', isHead ? px(2) : '1px');
      set(line, 'transform', `scaleX(${step(t, at, 0.42, MECH).toFixed(4)})`);
    });
    exitStyle(this.root, t, ctx, p.exit);
  }
}
