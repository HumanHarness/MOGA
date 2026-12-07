// <km-glow>: the purple light rising from the bottom of the frame, as on kumomado.com's hero: two soft blobs that
// drift slowly. amount (keyframe it) fades it in and out; hue shifts it from the site's purple toward another colour.
import { BASE, h, set, type Ctx } from './km.ts';

type Props = { amount: number; color: string; color2: string; x: number; y: number; spread: number };

export default class KmGlow extends HTMLElement {
  private g?: HTMLElement;
  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.g) {
      this.g = h('div', 'abs g');
      this.replaceChildren(h('style', '', BASE('km-glow') + 'km-glow .g { inset: 0; }'), this.g);
    }
    // spread: how many frames wide the box is, so a glow set far back in depth keeps the blobs a frame's size
    const k = Math.max(1, p.spread || 1);
    const W = ctx.width / k,
      H = ctx.height / k;
    const BW = ctx.width,
      BH = ctx.height;
    const dx = Math.sin(t * 0.35) * W * 0.04;
    const dy = Math.cos(t * 0.27) * H * 0.03;
    const cx = p.x * BW + dx,
      cy = p.y * BH + dy;
    const a = Math.max(0, p.amount);
    set(
      this.g,
      'background',
      [
        `radial-gradient(${(W * 0.42).toFixed(0)}px ${(H * 0.5).toFixed(0)}px at ${cx.toFixed(0)}px ${cy.toFixed(0)}px, ${p.color}${hex(0.75 * a)} 0%, ${p.color}${hex(0.28 * a)} 45%, transparent 100%)`,
        `radial-gradient(${(W * 0.3).toFixed(0)}px ${(H * 0.36).toFixed(0)}px at ${(cx + W * 0.22 - dx * 2).toFixed(0)}px ${(cy + H * 0.06).toFixed(0)}px, ${p.color2}${hex(0.5 * a)} 0%, transparent 100%)`,
        `radial-gradient(${(W * 0.34).toFixed(0)}px ${(H * 0.4).toFixed(0)}px at ${(cx - W * 0.26 + dx).toFixed(0)}px ${(cy + H * 0.1).toFixed(0)}px, ${p.color}${hex(0.4 * a)} 0%, transparent 100%)`,
      ].join(', '),
    );
  }
}
const hex = (a: number) =>
  Math.round(Math.min(1, Math.max(0, a)) * 255)
    .toString(16)
    .padStart(2, '0');
