// <stat-tile>: a number that counts up on M3E's springs. The tile springs in (expressive spatial), the number counts
// on a long decelerating curve and the bar fills, all from t alone. Its badge is a layer of its own (<expressive-shape>).
type Props = { label: string; target: number; unit: string; start: number };
type Ctx = {
  ease: (ease: unknown, s: number) => number;
  width?: number;
  height?: number;
};
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.default}';
const COUNT = { curve: 'outQuart', dur: 1.8 };

export default class StatTile extends HTMLElement {
  private parts?: { card: HTMLElement; num: HTMLElement; label: HTMLElement; fill: HTMLElement; track: HTMLElement };
  private fitted = '';

  build() {
    let card!: HTMLElement, num!: HTMLElement, label!: HTMLElement, fill!: HTMLElement, track!: HTMLElement;
    // light DOM: the stage's --md-sys-* tokens reach it
    this.append(
      <style>{`
        stat-tile { display: block; }
        stat-tile .card { box-sizing: border-box; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden;
          border-radius: var(--md-sys-shape-corner-extra-large); background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface);
          font-family: var(--md-sys-typescale-display-large-font); transform-origin: 50% 60%; position: relative; }
        stat-tile .num { width: max-content; white-space: nowrap; line-height: 1; font-weight: 700; letter-spacing: -0.02em; color: var(--md-sys-color-primary); font-variant-numeric: tabular-nums; }
        stat-tile .label { line-height: 1.2; color: var(--md-sys-color-on-surface-variant); }
        stat-tile .track { flex: none; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-secondary-container); overflow: hidden; }
        stat-tile .fill { height: 100%; border-radius: inherit; background: var(--md-sys-color-primary); transform-origin: left; }
      `}</style>,
      <div class="card" ref={(e: HTMLElement) => (card = e)}>
        <div class="num" ref={(e: HTMLElement) => (num = e)} />
        <div class="label" ref={(e: HTMLElement) => (label = e)} />
        <div class="track" ref={(e: HTMLElement) => (track = e)}>
          <div class="fill" ref={(e: HTMLElement) => (fill = e)} />
        </div>
      </div>,
    );
    this.parts = { card, num, label, fill, track };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.parts) this.build();
    const { card, num, label, fill, track } = this.parts!;
    // sizes follow the box (designed at 560 px), and the number shrinks further if its final value would not fit
    const W = ctx.width || this.clientWidth || 560;
    const H = ctx.height || this.clientHeight || 560;
    const u = Math.max(0.3, Math.min(W, H) / 560);
    const pad = 56 * u;
    const final = `${Math.round(p.target).toLocaleString('en-US')}${p.unit}`;
    const key = `${W}x${H}|${final}`;
    if (key !== this.fitted) {
      this.fitted = key;
      card.style.padding = `${pad}px`;
      card.style.gap = `${20 * u}px`;
      label.style.fontSize = `${40 * u}px`;
      track.style.height = `${20 * u}px`;
      num.textContent = final;
      num.style.fontSize = `${132 * u}px`;
      const room = W - 2 * pad;
      const wide = num.offsetWidth;
      if (wide > room) num.style.fontSize = `${(132 * u * room) / wide}px`;
    }
    const s = t - p.start;
    // the tile: scale up from 0.86 on the expressive spring (it swings a little past 1), opacity on the effects spring
    const k = ctx.ease(SPATIAL, s);
    card.style.transform = `translateY(${(1 - k) * 80}px) scale(${0.86 + 0.14 * k})`;
    card.style.opacity = String(Math.min(1, ctx.ease(EFFECTS, s)));
    // the number counts a beat later on a long decelerating curve (a spring would be over before the eye could read
    // it); the bar fills with it
    const c = Math.max(0, Math.min(1, ctx.ease(COUNT, s - 0.2)));
    num.textContent = `${Math.round(c * p.target).toLocaleString('en-US')}${p.unit}`;
    label.textContent = p.label;
    fill.style.transform = `scaleX(${c})`;
  }
}
