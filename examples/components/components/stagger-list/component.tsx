// <stagger-list>: rows that enter one after another on M3E's expressive spatial spring, and a selection that moves
// between them (the layer keyframes `selected`, on any spring). Each row's avatar is a rounded square that turns into a
// circle, and a quarter, when its row is picked.
type Props = { items: string[]; start: number; each: number; selected: number };
type Ctx = {
  ease: (ease: string, s: number) => number;
  token: (name: string) => string;
};
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.default}';
const ROW = 132;

export default class StaggerList extends HTMLElement {
  private rows: { row: HTMLElement; shape: HTMLElement; text: HTMLElement }[] = [];
  private pill?: HTMLElement;
  private shown = '';

  build(items: string[]) {
    this.replaceChildren(
      <style>{`
        stagger-list { display: block; position: relative; font-family: var(--md-sys-typescale-title-large-font); }
        stagger-list .pill { position: absolute; left: 0; right: 0; height: ${ROW - 12}px; border-radius: var(--md-sys-shape-corner-full);
          background: var(--md-sys-color-secondary-container); }
        stagger-list .row { position: absolute; left: 0; right: 0; height: ${ROW - 12}px; display: flex; align-items: center; gap: 32px; padding: 0 40px;
          border-radius: var(--md-sys-shape-corner-large); }
        stagger-list .avatar { width: 84px; height: 84px; flex: none; }
        stagger-list .text { font-size: 48px; font-weight: 500; color: var(--md-sys-color-on-surface); white-space: nowrap; }
      `}</style>,
      <div class="pill" ref={(e: HTMLElement) => (this.pill = e)} />,
    );
    this.rows = items.map((item, i) => {
      let shape!: HTMLElement, text!: HTMLElement;
      const row = (
        <div class="row" style={{ top: `${i * ROW}px` }}>
          <div class="avatar" ref={(e: HTMLElement) => (shape = e)} />
          <div class="text" ref={(e: HTMLElement) => (text = e)}>
            {item}
          </div>
        </div>
      ) as HTMLElement;
      this.append(row);
      return { row, shape, text };
    });
    this.shown = JSON.stringify(items);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify(p.items)) this.build(p.items);
    this.rows.forEach(({ row, shape }, i) => {
      // row i starts `each` seconds after the one before it: it rises 56 px on the spatial spring and fades on effects
      const s = t - p.start - i * p.each;
      const k = ctx.ease(SPATIAL, s);
      row.style.transform = `translateY(${(1 - k) * 56}px)`;
      row.style.opacity = String(Math.max(0, Math.min(1, ctx.ease(EFFECTS, s))));
      const on = Math.max(0, 1 - Math.abs(p.selected - i));
      // the large corner (16 px) to a full circle (42 px), and its colour, as the selection arrives
      shape.style.borderRadius = `${16 + on * 26}px`;
      shape.style.transform = `rotate(${on * 45}deg)`;
      shape.style.background = ctx.token(on > 0.5 ? 'md.sys.color.primary' : 'md.sys.color.tertiary-container');
    });
    // the selection pill sits under the selected row; it fades in once the rows are in
    const pill = this.pill!;
    pill.style.top = `${p.selected * ROW}px`;
    pill.style.opacity = String(Math.max(0, Math.min(1, ctx.ease(EFFECTS, t - p.start - this.rows.length * p.each))));
  }
}
