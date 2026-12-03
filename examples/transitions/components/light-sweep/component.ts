// <light-sweep>: a band of light crosses the frame at a slant. Ahead of it the picture is untouched; under it the
// picture burns bright and soft (a backdrop filter, so it lights whatever shot is under it); at the cut the band is
// widest and the frame flashes to the scheme's lightest surface for a frame or two; then it carries on out the far
// side over the new shot. A premium product-film move: light edged with a tint of the primary colour, so it reads
// on a light ground as well as a dark one.
import { COVER, REVEAL, baseCss, clamp, h, mix, phase, set, type Ctx } from './cover.ts';

type Props = { angle: number; width: number; flash: number; hold: number; progress: number };

export default class LightSweep extends HTMLElement {
  private p?: { rig: HTMLElement; band: HTMLElement; core: HTMLElement; wash: HTMLElement };

  build() {
    const core = h('div', 'core');
    const band = h('div', 'band', core);
    const rig = h('div', 'rig', band);
    const wash = h('div', 'wash');
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('light-sweep') +
          `
        light-sweep .rig { inset: -50%; }
        light-sweep .band { position: absolute; top: 0; bottom: 0; left: 50%; will-change: transform, width; }
        light-sweep .core { position: absolute; inset: 0; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--md-sys-color-primary) 22%, transparent) 30%, color-mix(in srgb, var(--md-sys-color-surface-bright) 92%, transparent) 50%, color-mix(in srgb, var(--md-sys-color-primary) 22%, transparent) 70%, transparent); }
        light-sweep .wash { background: var(--md-sys-color-surface-bright); }
      `,
      ),
      rig,
      wash,
    );
    this.p = { rig, band, core, wash };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { rig, band, wash } = this.p!;
    const W = ctx.width || 1920;
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.04, p.progress ?? -1);
    set(rig, 'transform', `rotate(${(p.angle ?? 18).toFixed(2)}deg)`);
    // the band's centre runs from far left to far right of the turned rig (twice the frame wide); it is widest at the cut
    const travel = reveal > 0 ? 0.5 + 0.5 * ctx.ease(REVEAL, reveal, 1) : 0.5 * ctx.ease(COVER, cover, 1);
    const swell = reveal > 0 ? 1 - reveal : cover;
    const width = W * clamp(p.width ?? 0.35, 0.05, 1) * mix(0.5, 1.6, swell * swell);
    const x = (travel - 0.5) * W * 2.2 - width / 2;
    set(band, 'width', `${width.toFixed(1)}px`);
    set(band, 'transform', `translateX(${x.toFixed(1)}px)`);
    // under the band the picture brightens and softens, most at the cut
    const k = swell * swell;
    set(
      band,
      'backdropFilter',
      k > 0.01 ? `brightness(${mix(1.1, 1.8, k).toFixed(3)}) saturate(${mix(1.1, 0.7, k).toFixed(3)}) blur(${(k * 6).toFixed(2)}px)` : '',
    );
    set(band, 'opacity', clamp(Math.min(cover * 4, (1 - reveal) * 4)).toFixed(3));
    // the flash: the whole frame washes to the lightest surface around the cut (hides it), fading fast either side
    const flash = clamp(p.flash ?? 1);
    const near = cover >= 1 && reveal <= 0 ? 1 : reveal > 0 ? Math.pow(1 - reveal, 6) : Math.pow(cover, 8);
    set(wash, 'opacity', (flash * near).toFixed(3));
  }
}
