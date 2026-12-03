// <tile-dissolve>: the frame fills with tiles that pop up in a ripple from a point, rounded while they grow and square
// once they meet, so the frame ends one solid colour; the cut happens under them, and they shrink away in the same
// ripple, uncovering the new shot. `order: random` scatters them instead, like a dissolve.
import { COVER, REVEAL, baseCss, clamp, h, hash, mix, paletteOf, phase, roleVar, set, type Ctx } from './cover.ts';

type Props = { size: number; x: number; y: number; order: 'ripple' | 'random'; palette: string; hold: number; progress: number };

/** When each tile of a cols × rows grid starts, as a fraction 0–1 of the stagger: by distance from (x, y) in the
 * grid (fractions of it), or shuffled (seeded). */
export function tileDelays(cols: number, rows: number, x: number, y: number, order: Props['order']): number[] {
  const out: number[] = [];
  const cx = x * (cols - 1);
  const cy = y * (rows - 1);
  let max = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const d = order === 'random' ? hash(c, r * 131 + cols) : Math.hypot(c - cx, r - cy);
      out.push(d);
      max = Math.max(max, d);
    }
  return out.map((d) => (max > 0 ? d / max : 0));
}

export default class TileDissolve extends HTMLElement {
  private p?: { back: HTMLElement; grid: HTMLElement; tiles: HTMLElement[]; key: string };

  build(cols: number, rows: number, key: string) {
    const tiles = Array.from({ length: cols * rows }, () => h('i', 'tile'));
    const grid = h('div', 'grid', ...tiles);
    // a solid backing behind the grid, shown only while every tile is full, so no hairline seams show at the cut
    const back = h('div', 'back');
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('tile-dissolve') +
          `
        tile-dissolve .grid { display: grid; }
        tile-dissolve .tile { display: block; will-change: transform; }
      `,
      ),
      back,
      grid,
    );
    this.p = { back, grid, tiles, key };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    // tiles of about `size` px at 1080p, a whole number across and down
    const px = (clamp(p.size || 120, 40, 360) * H) / 1080;
    const cols = Math.max(2, Math.round(W / px));
    const rows = Math.max(2, Math.round(H / px));
    const key = `${cols}x${rows}`;
    if (this.p?.key !== key) this.build(cols, rows, key);
    const { back, grid, tiles } = this.p!;
    set(grid, 'gridTemplate', `repeat(${rows}, 1fr) / repeat(${cols}, 1fr)`);
    const delays = tileDelays(cols, rows, clamp(p.x ?? 0.5), clamp(p.y ?? 0.5), p.order);
    const [main, second] = paletteOf(p.palette);
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.06, p.progress ?? -1);
    // each tile takes 45 % of the phase; the ripple spreads them over the rest
    const own = 0.45;
    let least = 1;
    tiles.forEach((tile, i) => {
      const d = delays[i]! * (1 - own);
      let s: number;
      if (reveal > 0) s = 1 - ctx.ease(REVEAL, clamp((reveal - d) / own), 1);
      else s = ctx.ease(COVER, clamp((cover - d) / own), 1);
      least = Math.min(least, s);
      // a little over full size once grown, so neighbours meet without a seam; round while small, square when full
      set(tile, 'transform', `scale(${(s * mix(1, 1.08, s)).toFixed(4)})`);
      set(tile, 'borderRadius', `${mix(50, 0, s * s).toFixed(1)}%`);
      set(tile, 'background', `color-mix(in srgb, ${roleVar(main!)} ${mix(55, 100, clamp(s / 0.8)).toFixed(0)}%, ${roleVar(second!)})`);
    });
    set(back, 'background', roleVar(main!));
    set(back, 'opacity', least >= 0.999 ? '1' : '0');
  }
}
