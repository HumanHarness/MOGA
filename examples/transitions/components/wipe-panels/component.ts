// <wipe-panels>: bands of colour slice across the frame at a slant, one after another, until the frame is covered;
// the cut happens under them, and they carry on out of the far side, the top band first, so each colour peels away
// before the new shot shows. The classic broadcast wipe, in the scheme's own colours.
import { COVER, REVEAL, baseCss, clamp, h, paletteOf, phase, roleVar, set, type Ctx } from './cover.ts';

type Props = {
  panels: number;
  direction: 'left' | 'right' | 'up' | 'down';
  angle: number;
  palette: string;
  hold: number;
  progress: number;
};

/** How far along panel i of n is, given the whole phase p (0 → 1): they start a stagger apart and all finish at 1. */
export function staggered(p: number, i: number, n: number, gap = 0.16): number {
  const span = 1 - gap * (n - 1);
  return clamp((p - i * gap) / span);
}

export default class WipePanels extends HTMLElement {
  private p?: { rig: HTMLElement; bands: HTMLElement[] };
  private shown = '';

  build(p: Props) {
    const n = Math.round(clamp(p.panels || 3, 1, 4));
    const bands = Array.from({ length: n }, () => h('div', 'band'));
    const rig = h('div', 'rig', ...bands);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('wipe-panels') +
          `
        wipe-panels .rig { inset: -60%; }
        wipe-panels .band { position: absolute; inset: 0; will-change: transform; }
      `,
      ),
      rig,
    );
    this.p = { rig, bands };
    this.shown = String(n);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== String(Math.round(clamp(p.panels || 3, 1, 4)))) this.build(p);
    const { rig, bands } = this.p!;
    const n = bands.length;
    const colours = paletteOf(p.palette);
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.06, p.progress ?? -1);
    // the rig is turned so the bands travel along `direction`, slanted by `angle`
    const turn = { left: 180, right: 0, up: -90, down: 90 }[p.direction] ?? 0;
    set(rig, 'transform', `rotate(${(turn + (p.angle ?? 12)).toFixed(2)}deg)`);
    bands.forEach((b, i) => {
      // bottom band first on the way in; top band first on the way out
      const cin = ctx.ease(COVER, staggered(cover, i, n), 1);
      const cout = ctx.ease(REVEAL, staggered(reveal, n - 1 - i, n), 1);
      const x = reveal > 0 ? cout * 101 : (cin - 1) * 101;
      set(b, 'background', roleVar(colours[(n - 1 - i) % colours.length]!));
      set(b, 'transform', `translateX(${x.toFixed(3)}%)`);
      set(b, 'visibility', (reveal <= 0 && cin <= 0) || cout >= 1 ? 'hidden' : 'visible');
    });
  }
}
