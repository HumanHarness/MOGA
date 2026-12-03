// <nav-pill>: a navigation bar whose active indicator stretches as it moves, the M3 Expressive way: its leading edge
// runs ahead on the fast spatial spring and its trailing edge catches up on the slow one. `steps` says when it moves.
type Step = { at: number; to: number };
type Props = { tabs: string[]; steps: Step[]; start: number };
type Ctx = {
  ease: (ease: string, s: number) => number;
  tween: (a: unknown, b: unknown, ease: string, s: number) => string;
  token: (name: string) => string;
  width?: number;
  height?: number;
};
const FAST = '{md.sys.motion.spring.expressive.spatial.fast}';
const SLOW = '{md.sys.motion.spring.expressive.spatial.slow}';
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.default}';
const TAB = 260;

export default class NavPill extends HTMLElement {
  private bar?: HTMLElement;
  private pill?: HTMLElement;
  private labels: HTMLElement[] = [];
  private shown = '';

  build(tabs: string[]) {
    this.labels = [];
    this.replaceChildren(
      <style>{`
        nav-pill { display: block; position: relative; }
        nav-pill .bar { position: relative; display: flex; padding: 16px; border-radius: var(--md-sys-shape-corner-full);
          background: var(--md-sys-color-surface-container); width: max-content; transform-origin: 50% 50%; position: absolute; left: 50%; top: 50%; }
        nav-pill .pill { position: absolute; top: 16px; bottom: 16px; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-primary); }
        nav-pill .tab { position: relative; width: ${TAB}px; height: 112px; display: grid; place-items: center;
          font: 600 40px/1 var(--md-sys-typescale-label-large-font); }
      `}</style>,
      <div class="bar" ref={(e: HTMLElement) => (this.bar = e)}>
        <div class="pill" ref={(e: HTMLElement) => (this.pill = e)} />
        {tabs.map((t) => (
          <div class="tab" ref={(e: HTMLElement) => this.labels.push(e)}>
            {t}
          </div>
        ))}
      </div>,
    );
    this.shown = JSON.stringify(tabs);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify(p.tabs)) this.build(p.tabs);
    // the bar springs in
    const k = ctx.ease(SPATIAL, t - p.start);
    // the bar is drawn at its own size and scaled to fit the element's box, centred in it
    const natural = { w: 32 + p.tabs.length * TAB, h: 144 };
    const W = ctx.width || this.clientWidth || natural.w;
    const H = ctx.height || this.clientHeight || natural.h;
    const fit = Math.min(W / natural.w, H / natural.h);
    this.bar!.style.transform = `translate(-50%, -50%) translateY(${(1 - k) * 60 * fit}px) scale(${fit * (0.9 + 0.1 * k)})`;
    this.bar!.style.opacity = String(Math.max(0, Math.min(1, ctx.ease(EFFECTS, t - p.start))));
    // where the indicator was and is going: each step moves it from the last tab to `to`
    let left = 0,
      right = 1,
      from = 0;
    for (const st of [...p.steps].sort((a, b) => a.at - b.at)) {
      if (t < st.at) break;
      const s = t - st.at;
      const ahead = st.to > from;
      // the edge on the side it moves to leads (fast spring), the other trails (slow spring)
      const lead = ctx.ease(FAST, s),
        trail = ctx.ease(SLOW, s);
      left = from + (st.to - from) * (ahead ? trail : lead);
      right = from + 1 + (st.to - from) * (ahead ? lead : trail);
      from = st.to;
    }
    this.pill!.style.left = `${16 + left * TAB}px`;
    this.pill!.style.width = `${(right - left) * TAB}px`;
    // a label is on-primary while the pill covers it, on-surface-variant otherwise
    this.labels.forEach((l, i) => {
      const cover = Math.max(0, Math.min(1, Math.min(right, i + 1) - Math.max(left, i)));
      l.style.color = ctx.tween(ctx.token('md.sys.color.on-surface-variant'), ctx.token('md.sys.color.on-primary'), 'linear', cover, 1) as string;
    });
  }
}
