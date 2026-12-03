// <lower-third>: who is speaking, at the bottom left (or right) of the title-safe area, on a plate that keeps it
// legible over any footage. The accent bar grows first, the plate wipes open from it, the name rises out of its mask a
// beat later and the role after it. It holds long enough to read both twice, then leaves in reverse, faster than it
// came: the words drop away, the plate wipes shut into the bar, the bar shrinks right behind it.
import { FADE, LEAVE, POP, REVEAL, baseCss, clamp, h, leaveAt, mix, readTime, scaleOf, set, type Ctx } from './motion.ts';

type Props = {
  name: string;
  role: string;
  side: 'left' | 'right';
  accent: 'primary' | 'secondary' | 'tertiary';
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

const WIPE = { curve: 'out(4)', dur: 0.65 };

export default class LowerThird extends HTMLElement {
  private p?: { strap: HTMLElement; plate: HTMLElement; bar: HTMLElement; name: HTMLElement; role: HTMLElement; words: HTMLElement };
  private shown = '';

  build(p: Props) {
    const name = h('span', 'u', p.name);
    const role = h('span', 'u', p.role);
    const words = h('div', 'words', h('div', 'name', h('span', 'm', name)), ...(p.role ? [h('div', 'role', h('span', 'm', role))] : []));
    const plate = h('div', 'plate');
    const bar = h('div', 'bar');
    const strap = h('div', 'strap', plate, bar, words);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('lower-third') +
          `
        lower-third .strap { position: absolute; bottom: 12%; display: flex; align-items: stretch; }
        lower-third[data-side=left] .strap { left: 6%; }
        lower-third[data-side=right] .strap { right: 6%; flex-direction: row-reverse; }
        lower-third .plate { position: absolute; inset: 0; border-radius: var(--md-sys-shape-corner-large); background: var(--md-sys-color-surface-container-highest);
          box-shadow: var(--md-sys-elevation-level2); }
        lower-third .bar { position: relative; width: 10em; margin: 20em 0 20em 20em; border-radius: var(--md-sys-shape-corner-full); }
        lower-third[data-side=right] .bar { margin: 20em 20em 20em 0; }
        lower-third .words { position: relative; display: flex; flex-direction: column; justify-content: center; gap: 6em; padding: 26em 40em 26em 26em; white-space: nowrap; }
        lower-third[data-side=right] .words { padding: 26em 26em 26em 40em; text-align: right; }
        lower-third .name { font-size: 50em; font-weight: 700; line-height: 1.1; letter-spacing: -0.01em; }
        lower-third .role { font-size: 30em; font-weight: 450; line-height: 1.25; color: var(--md-sys-color-on-surface-variant); }
      `,
      ),
      strap,
    );
    this.p = { strap, plate, bar, name, role, words };
    this.shown = JSON.stringify([p.name, p.role]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.name, p.role])) this.build(p);
    const { strap, plate, bar, name, role } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.side = p.side;
    set(this, 'fontSize', `${k}px`);
    set(bar, 'background', `var(--md-sys-color-${p.accent})`);

    const s0 = p.start;
    const tName = s0 + 0.22;
    const tRole = s0 + 0.36;
    const landed = (p.role ? tRole : tName) + REVEAL.dur;
    // read twice: a name strap is glanced at while someone talks, so it stays long enough for a second look
    const out = leaveAt(ctx, landed, p.hold, Math.max(3, 2 * readTime(`${p.name} ${p.role}`)), 0.56);
    const leaving = p.exit ? t - out : -1;

    // bar: grows from its foot on the fast spring (a little give at the top); leaving, it shrinks just behind the plate
    // so it is never left standing alone
    const grow = ctx.ease(POP, t - s0);
    const shrink = leaving > 0 ? ctx.ease(LEAVE, leaving - 0.16) : 0;
    set(bar, 'transformOrigin', 'bottom');
    set(bar, 'transform', `scaleY(${Math.max(0, grow - shrink).toFixed(4)})`);
    set(bar, 'opacity', clamp(t - s0 >= 0 ? 1 - shrink : 0).toFixed(3));

    // plate: wipes open away from the bar, and shut toward it
    const open = ctx.ease(WIPE, t - s0 - 0.08) - (leaving > 0 ? ctx.ease(LEAVE, leaving - 0.12) : 0);
    const hidden = `${(100 * (1 - clamp(open))).toFixed(2)}%`;
    set(plate, 'clipPath', p.side === 'left' ? `inset(0 ${hidden} 0 0 round 0)` : `inset(0 0 0 ${hidden} round 0)`);

    // name and role rise out of their masks; leaving, they drop back into them, role first
    const word = (u: HTMLElement, at: number, lead: number) => {
      const r = ctx.ease(REVEAL, t - at);
      const l = leaving > 0 ? ctx.ease(LEAVE, leaving - lead) : 0;
      set(u, 'transform', `translateY(${((1 - r) * 105 + l * 105).toFixed(2)}%)`);
      set(u, 'opacity', clamp(ctx.ease(FADE, t - at) - l).toFixed(3));
    };
    word(name, tName, 0.05);
    if (p.role) word(role, tRole, 0);

    // focus: steps back (dimmer, a little smaller toward its anchored corner) while something else takes the eye
    const f = clamp(p.focus);
    set(strap, 'transformOrigin', p.side === 'left' ? 'left bottom' : 'right bottom');
    set(strap, 'transform', `scale(${mix(0.94, 1, f).toFixed(4)})`);
    set(strap, 'opacity', mix(0.35, 1, f).toFixed(3));
  }
}
