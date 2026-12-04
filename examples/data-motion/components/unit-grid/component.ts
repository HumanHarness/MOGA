// <unit-grid>: a share shown as cells (a waffle chart): the empty grid ripples in from its corner, then the filled
// cells pop in one after another in reading order while the big number beside it counts with them. Reads as "73 in
// every 100" where a ring reads as a percentage. Keyframe `value` to fill more or fewer cells after it lands, and
// `focus` to push it back.
import { FADE, LABEL, POP, baseCss, clamp, fmt, h, leaveAt, mix, placesOf, set, stageAt, text, unitOf, type Ctx } from './data.ts';

type Props = {
  value: number;
  total: number;
  columns: number;
  shape: 'square' | 'circle';
  suffix: string;
  label: string;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** When cell i (of `filled`) fills, seconds after the fill starts: all of them within `spread`, the first ones a little
 * faster apart so the count gets going at once. */
export const fillAt = (i: number, filled: number, spread = 1.2) => (filled > 1 ? spread * (i / (filled - 1)) ** 1.15 : 0);

export default class UnitGrid extends HTMLElement {
  private p?: { stage: HTMLElement; grid: HTMLElement; cells: HTMLElement[]; num: HTMLElement; label: HTMLElement; side: HTMLElement };
  private shown = '';

  build(total: number) {
    const cells = Array.from({ length: total }, () => h('div', 'cell', h('div', 'ink')));
    const grid = h('div', 'abs grid', ...cells);
    const num = h('div', 'num');
    const label = h('div', 'label');
    const side = h('div', 'abs side', num, label);
    const stage = h('div', 'stage', grid, side);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('unit-grid') +
          `
        unit-grid .grid { display: grid; }
        unit-grid .cell { position: relative; background: var(--md-sys-color-surface-container-highest); }
        unit-grid .ink { position: absolute; inset: 0; border-radius: inherit; background: var(--md-sys-color-primary); }
        unit-grid .side { display: flex; flex-direction: column; justify-content: center; gap: 0.3em; }
        unit-grid .num { color: var(--md-sys-color-primary); font-weight: 700; line-height: 1; letter-spacing: -0.02em; white-space: nowrap; }
        unit-grid .label { white-space: normal; text-wrap: balance; }
      `,
      ),
      stage,
    );
    this.p = { stage, grid, cells, num, label, side };
    this.shown = String(total);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    const total = Math.max(1, Math.min(400, Math.round(p.total || 100)));
    if (this.shown !== String(total)) this.build(total);
    const P = this.p!;
    const u = unitOf(ctx);
    const W = ctx.width || 1600;
    const H = ctx.height || 900;
    set(this, 'fontSize', `${u}px`);
    const cols = Math.max(1, Math.min(total, Math.round(p.columns || 10)));
    const rows = Math.ceil(total / cols);
    // the grid takes the box's height (or 55 % of its width), the number and label the room beside it
    const stacked = W < H * 1.25;
    const gw = stacked ? Math.min(W, (H * 0.62 * cols) / rows) : Math.min(W * 0.55, (H * cols) / rows);
    const cell = gw / cols;
    const gap = cell * 0.16;
    const gh = cell * rows;
    const gx = stacked ? (W - gw) / 2 : 0;
    const gy = stacked ? 0 : (H - gh) / 2;
    set(P.grid, 'left', `${gx}px`);
    set(P.grid, 'top', `${gy}px`);
    set(P.grid, 'width', `${gw}px`);
    set(P.grid, 'height', `${gh}px`);
    set(P.grid, 'gridTemplateColumns', `repeat(${cols}, 1fr)`);
    set(P.grid, 'gap', `${gap}px`);
    set(P.grid, 'padding', '0');
    const radius = p.shape === 'circle' ? '50%' : `${(cell - gap) * 0.22}px`;
    if (stacked) {
      set(P.side, 'left', '0px');
      set(P.side, 'width', `${W}px`);
      set(P.side, 'top', `${gh + 32 * u}px`);
      set(P.side, 'height', `${Math.max(0, H - gh - 32 * u)}px`);
      set(P.side, 'alignItems', 'center');
      set(P.side, 'textAlign', 'center');
    } else {
      set(P.side, 'left', `${gw + 72 * u}px`);
      set(P.side, 'width', `${Math.max(0, W - gw - 72 * u)}px`);
      set(P.side, 'top', '0px');
      set(P.side, 'height', `${H}px`);
      set(P.side, 'alignItems', 'flex-start');
      set(P.side, 'textAlign', 'left');
    }
    const places = placesOf(p.value);
    const filled = clamp(Math.round(p.value), 0, total);
    const final = fmt(p.value, places) + p.suffix;
    const room = stacked ? W : W - gw - 72 * u;
    const roomH = stacked ? H - gh - 32 * u - LABEL * 1.2 * u * 2.5 : H * 0.45;
    const numPx = Math.max(24, Math.min(280 * u, roomH, (room / Math.max(2, [...final].length)) * 1.7));
    set(P.num, 'fontSize', `${numPx}px`);
    set(P.label, 'fontSize', `${LABEL * 1.15}em`);

    const s0 = p.start;
    const fillStart = s0 + 0.55;
    const spread = Math.min(1.4, 0.4 + filled * 0.012);
    const landed = fillStart + spread + 0.5;
    const out = leaveAt(ctx, landed, p.hold);
    const l = stageAt(P.stage, null, t, p.start, landed, out, p.exit, p.focus, u, ctx);

    // the empty grid ripples in from the top-left corner along its diagonals
    const diag = cols + rows - 2 || 1;
    P.cells.forEach((c, i) => {
      const x = i % cols,
        y = Math.floor(i / cols);
      const k = Math.max(0, ctx.ease(POP, t - s0 - ((x + y) / diag) * 0.45));
      set(c, 'borderRadius', radius);
      set(c, 'transform', `scale(${(k * (1 - l * 0.3)).toFixed(4)})`);
      set(c, 'opacity', clamp(k * 1.4).toFixed(3));
      // a filled cell pops its ink in, in reading order
      const ink = c.firstElementChild as HTMLElement;
      const on = i < filled;
      const f = on ? Math.max(0, ctx.ease(POP, t - fillStart - fillAt(i, filled, spread))) : 0;
      set(ink, 'transform', `scale(${f.toFixed(4)})`);
      set(ink, 'opacity', f > 0 ? '1' : '0');
    });
    // the number counts with the cells, the label under it
    const c = clamp(ctx.ease({ curve: 'out(2)', dur: spread + 0.3 }, t - fillStart));
    text(P.num, fmt(mix(0, p.value, c), places) + p.suffix);
    const na = clamp(ctx.ease(FADE, t - s0 - 0.3));
    set(P.num, 'opacity', na.toFixed(3));
    set(P.num, 'transform', `translateY(${((1 - na) * 24 * u).toFixed(2)}px)`);
    text(P.label, p.label);
    set(P.label, 'display', p.label ? '' : 'none');
    const la = clamp(ctx.ease(FADE, t - s0 - 0.5));
    set(P.label, 'opacity', la.toFixed(3));
  }
}
