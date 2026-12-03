// <ticker-band>: a dark band (dark in both themes) running a line of `//`-separated items right to left at a steady
// pace, as a machine's status ticker. It wipes in from the left. Items are `;` or line separated. Fills its box.
import { baseCss, exitStyle, h, typeSize, MECH, palette, rows, set, step, useFont, themeOf, type Ctx, type Look, weightVars } from './kit.ts';

type Props = Look & { items: string; speed: number };

export default class TickerBand extends HTMLElement {
  private p?: { band: HTMLElement; run: HTMLElement; key: string };

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) {
      const run = h('div', 'run eyebrow');
      const band = h('div', 'band', run);
      this.replaceChildren(
        h(
          'style',
          '',
          baseCss('ticker-band') +
            ` ticker-band .band { position: absolute; inset: 0; overflow: hidden; display: flex; align-items: center; }
              ticker-band .run { white-space: pre; will-change: transform; }`,
        ),
        band,
      );
      this.p = { band, run, key: '' };
    }
    useFont(ctx);
    const q = this.p;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const H = ctx.height || 40,
      W = ctx.width || 1920;
    const items = rows(p.items ?? '').map((r) => r.join(' '));
    const one = items.map((x) => `//  ${x}  `).join('');
    // enough copies to cover the band twice over
    const key = `${one}/${W}`;
    if (key !== q.key) {
      q.key = key;
      const per = Math.max(1, one.length * H * 0.5);
      q.run.textContent = one.repeat(Math.max(2, Math.ceil((2 * W) / per) + 1));
    }
    set(q.band, 'background', c.bar);
    set(q.band, 'color', c.barText);
    set(q.run, 'fontSize', `${Math.max(typeSize(ctx, 'micro'), H * 0.4).toFixed(2)}px`);
    const span = q.run.scrollWidth / Math.max(1, q.run.textContent!.length / Math.max(1, one.length));
    const x = -(((p.speed ?? 90) * t) % Math.max(1, span));
    set(q.run, 'transform', `translateX(${x.toFixed(2)}px)`);
    const k = step(t, 0, 0.42, MECH);
    set(q.band, 'clipPath', `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)`);
    exitStyle(q.band, t, ctx, p.exit ?? 'none');
    if (k < 1) set(q.band, 'clipPath', `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)`);
  }
}
