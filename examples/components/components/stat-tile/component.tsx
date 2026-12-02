// <stat-tile>: a number that counts up on M3E's springs. The tile springs in (expressive spatial), the number counts
// on the slow spatial spring, the bar fills, and a kit <m3e-shape> badge pops in and morphs, all from t alone.
type Props = { label: string; target: number; unit: string; start: number; shape: string };
type Ctx = {
  ease: (ease: unknown, s: number) => number;
  kit: (el: HTMLElement, props: Record<string, unknown>) => void;
};
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const SLOW = '{md.sys.motion.spring.expressive.spatial.slow}';
const FAST = '{md.sys.motion.spring.expressive.spatial.fast}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.default}';
const COUNT = { curve: 'outQuart', dur: 1.8 };

export default class StatTile extends HTMLElement {
  private parts?: { card: HTMLElement; num: HTMLElement; label: HTMLElement; fill: HTMLElement; badge: HTMLElement };

  build() {
    let card!: HTMLElement, num!: HTMLElement, label!: HTMLElement, fill!: HTMLElement, badge!: HTMLElement;
    // light DOM, so the kit element inside gets the kit's styles; the stage's --md-sys-* tokens reach it either way
    this.append(
      <style>{`
        stat-tile .card { box-sizing: border-box; width: 100%; height: 100%; padding: 56px; display: flex; flex-direction: column; justify-content: flex-end; gap: 20px;
          border-radius: var(--md-sys-shape-corner-extra-large); background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface);
          font-family: var(--md-sys-typescale-display-large-font); transform-origin: 50% 60%; position: relative; }
        stat-tile .num { font-size: 132px; line-height: 1; font-weight: 700; letter-spacing: -0.02em; color: var(--md-sys-color-primary); font-variant-numeric: tabular-nums; }
        stat-tile .label { font-size: 40px; line-height: 1.2; color: var(--md-sys-color-on-surface-variant); }
        stat-tile .track { height: 20px; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-secondary-container); overflow: hidden; }
        stat-tile .fill { height: 100%; border-radius: inherit; background: var(--md-sys-color-primary); transform-origin: left; }
        stat-tile .badge { position: absolute; top: 48px; right: 48px; }
      `}</style>,
      <div class="card" ref={(e: HTMLElement) => (card = e)}>
        <m3e-shape class="badge" ref={(e: HTMLElement) => (badge = e)} />
        <div class="num" ref={(e: HTMLElement) => (num = e)} />
        <div class="label" ref={(e: HTMLElement) => (label = e)} />
        <div class="track">
          <div class="fill" ref={(e: HTMLElement) => (fill = e)} />
        </div>
      </div>,
    );
    this.parts = { card, num, label, fill, badge };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.parts) this.build();
    const { card, num, label, fill, badge } = this.parts!;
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
    // the badge: a kit shape popping in on the fast spring, then morphing cookie → the shape asked for
    const pop = ctx.ease(FAST, s - 0.35);
    badge.style.transform = `scale(${Math.max(0, pop)})`;
    ctx.kit(badge, {
      from: 'cookie-9',
      to: p.shape,
      morph: Math.max(0, Math.min(1, ctx.ease(SPATIAL, s - 0.9))),
      rotation: 90 * ctx.ease(SLOW, s - 0.9),
      width: 120,
      height: 120,
      color: '{md.sys.color.tertiary}',
      icon: 'trending-up',
      iconColor: '{md.sys.color.on-tertiary}',
    });
  }
}
