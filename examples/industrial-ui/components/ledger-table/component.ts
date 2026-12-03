// <ledger-table>: a table divided by hairlines and nothing else (no boxes, no shadows). A figure label and a `//`
// title over a heavy rule, then the rules draw out row by row and column by column, and the cells decode into place:
// the first row is the header (small, bold), the cells under it figures in the wide face or words in bold Chinese.
// Cells are `a|b|c` lines. Anchored at the top left; the table fills the box's width.
import {
  baseCss,
  CJK,
  decode,
  exitStyle,
  font,
  h,
  MECH,
  palette,
  rows,
  set,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  weightVars,
  weightCss,
} from './kit.ts';

type Props = Look & { fig: string; title: string; cells: string; rowHeight: number; scale: number };

const isFigure = (v: string) => /^[\d.,:%/+\-\s]+[A-Za-z%]*\s*[A-Za-z]*$/.test(v.trim()) && /\d/.test(v);

export default class LedgerTable extends HTMLElement {
  private p?: { root: HTMLElement; fig: HTMLElement; title: HTMLElement; heavy: HTMLElement; grid: HTMLElement; lines: HTMLElement; bottom: HTMLElement };

  build() {
    const fig = h('div', 'eyebrow');
    const title = h('div', 'eyebrow title');
    const heavy = h('div', 'heavy');
    const grid = h('div', 'grid');
    const lines = h('div', 'lines');
    const bottom = h('i', 'rule bottom');
    const root = h('div', 'root', fig, title, heavy, h('div', 'body', lines, grid), bottom);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('ledger-table') +
          `
        ledger-table .root { position: absolute; left: 0; top: 0; right: 0; }
        ledger-table .heavy { transform-origin: 0 0; }
        ledger-table .body { position: relative; }
        ledger-table .grid { display: grid; position: relative; }
        ledger-table .cell { position: relative; white-space: nowrap; overflow: hidden; line-height: 1.15; }
        ledger-table .cell.head { font-family: ${CJK}; font-weight: ${weightCss('bold')}; }
        ledger-table .cell.name { font-family: ${CJK}; font-weight: ${weightCss('heavy')}; }
        ledger-table .cell.fig { font-weight: ${weightCss('bold')}; font-stretch: 112%; font-variant-numeric: tabular-nums; }
        ledger-table .cell.word { font-family: ${CJK}; font-weight: ${weightCss('heavy')}; }
        ledger-table .rule { position: absolute; display: block; }
        ledger-table .rule.top { left: 0; right: 0; top: 0; height: 1px; transform-origin: 0 0; }
        ledger-table .rule.left { left: 0; top: 0; bottom: 0; width: 1px; transform-origin: 0 0; }
        ledger-table .rule.bottom { position: relative; height: 1px; transform-origin: 0 0; }
      `,
      ),
      root,
    );
    this.p = { root, fig, title, heavy, grid, lines, bottom };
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

    text(
      q.fig,
      decode(
        p.fig ?? '',
        step(t, 0, 0.36, (x) => x),
        f,
        3,
      ),
    );
    set(q.fig, 'fontSize', font(ctx, 'label', k));
    set(q.fig, 'color', c.ink2);
    set(q.fig, 'display', p.fig ? 'block' : 'none');
    text(
      q.title,
      decode(
        p.title ?? '',
        step(t, 0.08, 0.36, (x) => x),
        f,
        5,
      ),
    );
    set(q.title, 'fontSize', font(ctx, 'label', k));
    set(q.title, 'marginTop', px(24));
    set(q.heavy, 'height', px(2));
    set(q.heavy, 'marginTop', px(14));
    set(q.heavy, 'background', c.ink);
    set(q.heavy, 'transform', `scaleX(${step(t, 0.1, 0.42, MECH).toFixed(4)})`);

    // the table: every cell a box of its own with a hairline on top (and on its left, past the first column), its
    // words set inside it from the top left, so a rule never runs through a word. The first column names the rows, the
    // first row names the columns; figures in the wide face, words in bold Chinese.
    const cs = rows(p.cells ?? '');
    const nr = cs.length,
      nc = Math.max(1, ...cs.map((r) => r.length));
    const rh = (p.rowHeight ?? 120) * k;
    set(q.grid, 'gridTemplateColumns', `minmax(0, 0.8fr) repeat(${Math.max(0, nc - 1)}, minmax(0, 1fr))`);
    set(q.grid, 'gridTemplateRows', `auto repeat(${Math.max(0, nr - 1)}, ${rh.toFixed(2)}px)`);
    set(q.grid, 'marginTop', px(40));
    set(q.lines, 'display', 'none');
    const cells = cs.flatMap((r, i) => Array.from({ length: nc }, (_, j) => [i, j, r[j] ?? ''] as const));
    if (q.grid.childElementCount !== cells.length)
      q.grid.replaceChildren(...cells.map(() => h('div', 'cell', h('i', 'rule top'), h('i', 'rule left'), h('span', 'v'))));
    cells.forEach(([i, j, v], n) => {
      const e = q.grid.children[n] as HTMLElement;
      const kind = i === 0 ? 'head' : j === 0 ? 'name' : isFigure(v) ? 'fig' : 'word';
      if (e.className !== `cell ${kind}`) e.className = `cell ${kind}`;
      set(e, 'padding', `${px(i === 0 ? 0 : 18)} ${px(18)} ${px(i === 0 ? 14 : 18)} ${px(j === 0 ? 0 : 22)}`);
      set(e, 'fontSize', font(ctx, kind === 'head' ? 'label' : kind === 'name' ? 'body' : kind === 'fig' ? 'lead' : 'body', k));
      set(e, 'color', kind === 'head' ? c.ink2 : c.ink);
      const [top, left, val] = [...e.children] as HTMLElement[];
      text(
        val!,
        decode(
          v,
          step(t, 0.6 + i * 0.1 + j * 0.045, 0.36, (x) => x),
          f,
          50 + n,
        ),
      );
      // hairlines draw out row by row, then column by column
      const kt = step(t, 0.2 + i * 0.06, 0.42, MECH);
      const kl = step(t, 0.36 + j * 0.06 + i * 0.03, 0.36, MECH);
      for (const [r, on, k2, horiz] of [
        [top!, i > 0, kt, true],
        [left!, j > 0 && i > 0, kl, false],
      ] as const) {
        set(r, 'display', on ? 'block' : 'none');
        set(r, 'background', c.ink);
        set(r, 'opacity', '0.75');
        set(r, 'transform', horiz ? `scaleX(${k2.toFixed(4)})` : `scaleY(${k2.toFixed(4)})`);
      }
    });
    set(q.bottom, 'background', c.ink);
    set(q.bottom, 'opacity', '0.75');
    set(q.bottom, 'transform', `scaleX(${step(t, 0.2 + nr * 0.06, 0.42, MECH).toFixed(4)})`);
    exitStyle(q.root, t, ctx, p.exit);
  }
}
