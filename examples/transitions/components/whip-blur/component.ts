// <whip-blur>: the smear of a whip pan. Over whatever moves under it (best a `push` transition between the two shots,
// or a camera pan), the picture blurs along the direction of travel, hardest at the cut, and streaks of light race
// across, so the cut disappears into the motion. A backdrop filter, so it smears the real shots; streak positions are
// seeded, so every render matches.
import { baseCss, clamp, h, hash, mix, phase, set, type Ctx } from './cover.ts';

type Props = { direction: 'left' | 'right' | 'up' | 'down'; strength: number; streaks: number; seed: number; hold: number; progress: number };

/** How hard the whip is at time t of an element `length` seconds long: rises on a steep ease-in to 1 at the cut and
 * falls on a steep ease-out after, so the frame is sharp at both ends. */
export function whipAt(t: number, length: number, hold: number, progress = -1): number {
  const { cover, reveal } = phase(t, length, hold, progress);
  return reveal > 0 ? Math.pow(1 - reveal, 2.5) : Math.pow(cover, 2.5);
}

export default class WhipBlur extends HTMLElement {
  private p?: { smear: HTMLElement; streaks: HTMLElement[]; key: string };

  build(n: number) {
    const streaks = Array.from({ length: n }, () => h('i', 'streak'));
    const smear = h('div', 'smear');
    const field = h('div', 'field', ...streaks);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('whip-blur') +
          `
        whip-blur .streak { position: absolute; left: 0; display: block; border-radius: 999px; will-change: transform; }
      `,
      ),
      smear,
      field,
    );
    this.p = { smear, streaks, key: String(n) };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    const n = Math.round(clamp(p.streaks ?? 10, 0, 30));
    if (this.p?.key !== String(n)) this.build(n);
    const { smear, streaks } = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const k = whipAt(t, ctx.duration, p.hold ?? 0.03, p.progress ?? -1);
    const strength = clamp(p.strength ?? 1, 0, 2);
    const vertical = p.direction === 'up' || p.direction === 'down';
    const sign = p.direction === 'left' || p.direction === 'up' ? -1 : 1;
    // the backdrop blur is round; the streaks carry the direction of travel
    set(smear, 'backdropFilter', k > 0.01 ? `blur(${(k * strength * 28 * (H / 1080)).toFixed(2)}px) brightness(${mix(1, 1.12, k).toFixed(3)})` : '');
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.03, p.progress ?? -1);
    const run = reveal > 0 ? 1 + reveal : cover; // 0 → 2 over the whole element
    const seed = Math.round(p.seed ?? 3);
    streaks.forEach((s, i) => {
      const lane = hash(seed + i, 1);
      const len = mix(0.25, 0.7, hash(seed + i, 2)) * (vertical ? H : W);
      const thick = mix(2, 14, hash(seed + i, 3) ** 2) * (H / 1080);
      const speed = mix(0.8, 1.4, hash(seed + i, 4));
      const span = (vertical ? H : W) + len;
      const along = (run / 2) * speed * span * 1.4 - len + (hash(seed + i, 5) - 0.5) * span * 0.4;
      const pos = sign > 0 ? along : (vertical ? H : W) - along - len;
      set(s, 'width', `${(vertical ? thick : len).toFixed(1)}px`);
      set(s, 'height', `${(vertical ? len : thick).toFixed(1)}px`);
      set(s, 'top', '0');
      set(
        s,
        'transform',
        vertical ? `translate(${(lane * W).toFixed(1)}px, ${pos.toFixed(1)}px)` : `translate(${pos.toFixed(1)}px, ${(lane * H).toFixed(1)}px)`,
      );
      set(s, 'opacity', (k * strength * mix(0.35, 0.9, hash(seed + i, 6))).toFixed(3));
      // streaks are the film's ink on a light film and light on a dark one, so they read on either
      const ink = ctx.theme === 'dark' ? 'var(--md-sys-color-surface-bright)' : 'var(--md-sys-color-on-surface)';
      set(
        s,
        'background',
        `linear-gradient(${vertical ? 180 : 90}deg, transparent, color-mix(in srgb, ${ink} ${ctx.theme === 'dark' ? 70 : 35}%, transparent), transparent)`,
      );
    });
  }
}
