// <ledger-table>: a table divided by hairlines and nothing else (no boxes, no shadows). A figure label and a `//`
// title over a heavy rule, then the rules draw out row by row and column by column, and the cells decode into place:
// the first row is the header (small, bold), the cells under it figures in the wide face or words in bold Chinese.
// Cells are `a|b|c` lines. Anchored at the top left; the table fills the box's width.
import { baseCss, CJK, decode, exitStyle, h, MECH, palette, rows, set, step, text, useFont, themeOf, type Ctx, type Look } from './kit.ts';

type Props = Look & { fig: string; title: string; cells: string; rowHeight: number; scale: number };

const isFigure = (v: string) => /^[\d.,:%/+\-\s]+[A-Za-z%]*\s*[A-Za-z]*$/.test(v.trim()) && /\d/.test(v);

export default class LedgerTable extends HTMLElement {
  private p?: { root: HTMLElement; fig: HTMLElement; title: HTMLElement; heavy: HTMLElement; grid: HTMLElement; lines: HTMLElement };

  build() {
    const fig = h('div', 'eyebrow');
    const title = h('div', 'eyebrow title');
    const heavy = h('div', 'heavy');
    const grid = h('div', 'grid');
    const lines = h('div', 'lines');
    const root = h('div', 'root', fig, title, heavy, h('div', 'body', lines, grid));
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
        ledger-table .cell { display: flex; flex-direction: column; justify-content: center; white-space: nowrap; }
        ledger-table .cell.head { font-family: ${CJK}; font-weight: 700; justify-content: flex-start; }
        ledger-table .cell.fig { font-weight: 700; font-stretch: 112%; font-variant-numeric: tabular-nums; }
        ledger-table .cell.word { font-family: ${CJK}; font-weight: 800; }
        ledger-table .lines i { position: absolute; display: block; }
      `,
      ),
      root,
    );
    this.p = { root, fig, title, heavy, grid, lines };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const f = ctx.frame;
    const W = ctx.width || 900;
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
    set(q.fig, 'fontSize', px(13));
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
    set(q.title, 'fontSize', px(15));
    set(q.title, 'marginTop', px(24));
    set(q.heavy, 'height', px(2));
    set(q.heavy, 'marginTop', px(14));
    set(q.heavy, 'background', c.ink);
    set(q.heavy, 'transform', `scaleX(${step(t, 0.1, 0.42, MECH).toFixed(4)})`);

    const cs = rows(p.cells ?? '');
    const nr = cs.length,
      nc = Math.max(1, ...cs.map((r) => r.length));
    const rh = (p.rowHeight ?? 120) * k;
    const headH = 70 * k;
    set(q.grid, 'gridTemplateColumns', `repeat(${nc}, 1fr)`);
    set(q.grid, 'gridTemplateRows', `${headH}px repeat(${Math.max(0, nr - 1)}, ${rh}px)`);
    set(q.grid, 'marginTop', px(60));
    set(q.lines, 'top', px(60));
    const cells = cs.flatMap((r, i) => Array.from({ length: nc }, (_, j) => [i, j, r[j] ?? ''] as const));
    if (q.grid.childElementCount !== cells.length) q.grid.replaceChildren(...cells.map(() => h('div', 'cell')));
    cells.forEach(([i, j, v], n) => {
      const e = q.grid.children[n] as HTMLElement;
      const kind = i === 0 ? 'head' : isFigure(v) ? 'fig' : 'word';
      if (e.className !== `cell ${kind}`) e.className = `cell ${kind}`;
      set(e, 'padding', `${px(i === 0 ? 20 : 0)} ${px(18)} 0 ${px(j === 0 ? 0 : 18)}`);
      set(e, 'fontSize', px(kind === 'head' ? 24 : kind === 'fig' ? 38 : 34));
      text(
        e,
        decode(
          v,
          step(t, 0.6 + i * 0.1 + j * 0.045, 0.36, (x) => x),
          f,
          50 + n,
        ),
      );
    });

    // hairlines: one under each row, one between columns; drawn out one after another
    const lines: [number, number, number, number, number][] = []; // x, y, w, h, start
    const total = headH + (nr - 1) * rh;
    for (let i = 0; i <= nr; i++) {
      const y = i === 0 ? 0 : headH + (i - 1) * rh;
      lines.push([0, y, W, 1, 0.2 + i * 0.045]);
    }
    for (let j = 1; j < nc; j++) lines.push([(W / nc) * j, 0, 1, total, 0.32 + j * 0.045]);
    if (q.lines.childElementCount !== lines.length) q.lines.replaceChildren(...lines.map(() => h('i')));
    set(q.lines, 'position', 'absolute');
    set(q.lines, 'left', '0');
    set(q.lines, 'right', '0');
    lines.forEach(([x, y, w, hh, at], n) => {
      const e = q.lines.children[n] as HTMLElement;
      const kk = step(t, at, 0.42, MECH);
      set(e, 'left', `${x}px`);
      set(e, 'top', `${y}px`);
      set(e, 'width', `${w}px`);
      set(e, 'height', `${hh}px`);
      set(e, 'background', c.ink);
      set(e, 'opacity', '0.8');
      set(e, 'transformOrigin', '0 0');
      set(e, 'transform', w > hh ? `scaleX(${kk.toFixed(4)})` : `scaleY(${kk.toFixed(4)})`);
    });
    exitStyle(q.root, t, ctx, p.exit);
  }
}
