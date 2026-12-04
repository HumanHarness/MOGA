// <wipe-panels>: bands of colour slice across the frame at a slant, one after another, until the frame is covered;
// the cut happens under them, and they carry on out of the far side, the top band first, so each colour peels away
// before the new shot shows. The classic broadcast wipe, in the scheme's own colours.
import { COVER, REVEAL, baseCss, clamp, h, paletteOf, phase, roleVar, set, shutterOf, type Ctx } from './cover.ts';

type Props = {
  panels: number;
  direction: 'left' | 'right' | 'up' | 'down';
  angle: number;
  palette: string;
  shutter: number;
  hold: number;
  progress: number;
};

/** How far along panel i of n is, given the whole phase p (0 → 1): they start a stagger apart and all finish at 1. */
export function staggered(p: number, i: number, n: number, gap = 0.16): number {
  const span = 1 - gap * (n - 1);
  return clamp((p - i * gap) / span);
}

/** Motion blur for a band of one colour sliding along x: a Gaussian along x leaves its middle as it is and turns each
 * edge into a soft ramp, so the band reaches 2σ further each side and fades in a mask, the ramp's steps a Gaussian's
 * (σ is 0.3 of the distance moved, as cover.ts motionBlur draws it). A mask is drawn on the GPU; an SVG blur filter
 * over a band 2.2 frames wide was drawn on the CPU every frame. */
export function smear(band: HTMLElement, dx: number) {
  const s = Math.abs(dx) * 0.3;
  const e = s < 0.25 ? 0 : 2 * s;
  set(band, 'left', `${(-e).toFixed(2)}px`);
  set(band, 'right', `${(-e).toFixed(2)}px`);
  const at = (k: number) => `${(k * s).toFixed(2)}px`;
  const mask = e
    ? `linear-gradient(to right, #0000 0, #00000029 ${at(1)}, #00000080 ${at(2)}, #000000d6 ${at(3)}, #000 ${at(4)}, #000 calc(100% - ${at(4)}), #000000d6 calc(100% - ${at(3)}), #00000080 calc(100% - ${at(2)}), #00000029 calc(100% - ${at(1)}), #0000 100%)`
    : '';
  set(band, 'maskImage', mask);
  set(band, 'webkitMaskImage', mask);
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

  /** Where band i is at time t, as a percent of its width along the rig (-101 waiting, 0 covering, 101 gone). */
  private at(t: number, i: number, n: number, p: Props, ctx: Ctx): number {
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.05, p.progress ?? -1);
    // bottom band first on the way in; top band first on the way out
    if (reveal > 0) return ctx.ease(REVEAL, staggered(reveal, n - 1 - i, n), 1) * 101;
    return (ctx.ease(COVER, staggered(cover, i, n), 1) - 1) * 101;
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== String(Math.round(clamp(p.panels || 3, 1, 4)))) this.build(p);
    const { rig, bands } = this.p!;
    const n = bands.length;
    const colours = paletteOf(p.palette);
    // the rig is turned so the bands travel along `direction`, slanted by `angle`; it is 2.2 frames wide
    const turn = { left: 180, right: 0, up: -90, down: 90 }[p.direction] ?? 0;
    set(rig, 'transform', `rotate(${(turn + (p.angle ?? 12)).toFixed(2)}deg)`);
    const span = (Math.abs(Math.cos((turn * Math.PI) / 180)) > 0.5 ? ctx.width || 1920 : ctx.height || 1080) * 2.2;
    const open = shutterOf(p.shutter, ctx.fps, p.progress ?? -1);
    bands.forEach((b, i) => {
      const x = this.at(t, i, n, p, ctx);
      set(b, 'background', roleVar(colours[(n - 1 - i) % colours.length]!));
      set(b, 'transform', `translateX(${x.toFixed(3)}%)`);
      set(b, 'visibility', x <= -101 || x >= 101 ? 'hidden' : 'visible');
      // smeared along its travel by how far it went while the shutter was open
      smear(b, open ? ((x - this.at(t - open, i, n, p, ctx)) / 100) * span : 0);
    });
  }
}
