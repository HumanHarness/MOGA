// <hub-spokes>: one thing at the centre and what connects to it. The hub pops in, then spokes draw out to the items
// around it one after another, clockwise from the top, each item popping in as its spoke arrives, and a small pulse
// runs out along each spoke while it holds. Keyframe `focus` to push it back.
import { FADE, LEAVE, POP, attr, baseCss, clamp, h, leaveAt, mix, s, set, stageAt, text, type Ctx } from './note.ts';

type Props = {
  center: string;
  items: string;
  start: number;
  every: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** The items named: "Docs, Slack, Figma" → ["Docs", "Slack", "Figma"]. */
export const itemsOf = (items: string) =>
  String(items ?? '')
    .split(/,|\n/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Where item i of n sits on the ring (radii rx, ry around 0, 0): clockwise from the top, an even count turned half a
 * step so none sits straight above the hub. */
export function seatOf(i: number, n: number, rx: number, ry: number): [number, number] {
  const a = -Math.PI / 2 + (Math.PI * 2 * (i + (n % 2 === 0 ? 0.5 : 0))) / Math.max(1, n);
  return [Math.cos(a) * rx, Math.sin(a) * ry];
}

/** Where the segment from (0, 0) toward (x, y) leaves a box of half sizes hw, hh centred on (0, 0), as a fraction. */
const exitOf = (x: number, y: number, hw: number, hh: number) => 1 / Math.max(Math.abs(x) / Math.max(1, hw), Math.abs(y) / Math.max(1, hh), 1e-6);

export default class HubSpokes extends HTMLElement {
  private p?: { stage: HTMLElement; svg: SVGElement; hub: HTMLElement; items: { el: HTMLElement; spoke: SVGElement; pulse: SVGElement }[] };
  private shown = '';

  build(p: Props) {
    const names = itemsOf(p.items);
    const svg = s('svg', { class: 'abs' });
    const hub = h('div', 'abs hub');
    const items = names.map((n) => {
      const spoke = s('line', { class: 'spoke' });
      const pulse = s('circle', { class: 'pulse' });
      svg.append(spoke, pulse);
      return { el: h('div', 'abs item', n), spoke, pulse };
    });
    const stage = h('div', 'stage', svg, ...items.map((i) => i.el), hub);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('hub-spokes') +
          `
        hub-spokes svg { left: 0; top: 0; overflow: visible; }
        hub-spokes .spoke { stroke: var(--md-sys-color-outline-variant); stroke-linecap: round; }
        hub-spokes .pulse { fill: var(--md-sys-color-primary); }
        hub-spokes .hub { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); font-weight: 700; border-radius: 999px;
          padding: 0.5em 1em; white-space: nowrap; letter-spacing: -0.01em; box-shadow: 0 0 0 0.5em color-mix(in srgb, var(--md-sys-color-primary) 18%, transparent); }
        hub-spokes .item { background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface); font-weight: 600; border-radius: 999px;
          padding: 0.42em 0.9em; white-space: nowrap; }
      `,
      ),
      stage,
    );
    this.p = { stage, svg, hub, items };
    this.shown = p.items;
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== p.items) this.build(p);
    const P = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = Math.max(0.25, Math.min(W / 1920, H / 1080));
    set(this, 'fontSize', `${u}px`);
    text(P.hub, p.center);
    set(P.hub, 'fontSize', `${68 * u}px`);
    attr(P.svg, 'width', W);
    attr(P.svg, 'height', H);
    const cx = W / 2,
      cy = H / 2;
    // measured while still: their pops are transforms
    const hw = P.hub.offsetWidth / 2,
      hh = P.hub.offsetHeight / 2;
    set(P.hub, 'left', `${cx - hw}px`);
    set(P.hub, 'top', `${cy - hh}px`);
    const n = P.items.length;
    const rx = W * 0.33,
      ry = H * 0.34;

    const each = Math.max(0.08, p.every || 0.18);
    const s0 = p.start;
    const spokesAt = s0 + 0.4;
    const reach = 0.45;
    const landed = spokesAt + each * Math.max(0, n - 1) + reach + 0.4;
    const out = leaveAt(ctx, landed, p.hold);
    stageAt(P.stage, null, t, p.start, landed, out, false, p.focus, u, ctx);
    const l = p.exit && t > out ? clamp(ctx.ease(LEAVE, t - out)) : 0;

    const hp = Math.max(0, ctx.ease(POP, t - s0));
    set(P.hub, 'transform', `scale(${(mix(0.5, 1, hp) * (1 - l * 0.3)).toFixed(4)})`);
    set(P.hub, 'opacity', (clamp(ctx.ease(FADE, t - s0)) * (1 - l)).toFixed(3));

    P.items.forEach((it, i) => {
      set(it.el, 'fontSize', `${46 * u}px`);
      const iw = it.el.offsetWidth / 2,
        ih = it.el.offsetHeight / 2;
      const [dx, dy] = seatOf(i, n, rx - iw * 0.6, ry - ih);
      const x = cx + dx,
        y = cy + dy;
      set(it.el, 'left', `${x - iw}px`);
      set(it.el, 'top', `${y - ih}px`);
      // the spoke runs from the hub's edge to the item's, a little gap at each end
      const from = exitOf(dx, dy, hw, hh) + (18 * u) / Math.hypot(dx, dy);
      const to = 1 - exitOf(-dx, -dy, iw, ih) - (18 * u) / Math.hypot(dx, dy);
      const at = spokesAt + i * each;
      const k = clamp(ctx.ease({ curve: 'out(3)', dur: reach }, t - at)) * (1 - l);
      const end = mix(from, to, k);
      attr(it.spoke, 'x1', (cx + dx * from).toFixed(1));
      attr(it.spoke, 'y1', (cy + dy * from).toFixed(1));
      attr(it.spoke, 'x2', (cx + dx * end).toFixed(1));
      attr(it.spoke, 'y2', (cy + dy * end).toFixed(1));
      attr(it.spoke, 'stroke-width', (5 * u).toFixed(2));
      set(it.spoke, 'opacity', k > 0.001 ? '1' : '0');
      // the item pops as its spoke arrives
      const ip = Math.max(0, ctx.ease(POP, t - at - reach * 0.6));
      set(it.el, 'transform', `scale(${(ip * (1 - l * 0.3)).toFixed(4)})`);
      set(it.el, 'opacity', (clamp(ip * 2) * (1 - l)).toFixed(3));
      // while it holds, a pulse runs out along each spoke, staggered so they never all fire together
      const period = 1.6;
      const ph = t - (at + reach + 0.3) - i * (period / Math.max(1, n));
      const run = ph > 0 ? (ph % period) / period : -1;
      const show = run >= 0 && run < 0.7 && l === 0;
      const pr = mix(from, to, clamp(run / 0.7));
      attr(it.pulse, 'cx', (cx + dx * pr).toFixed(1));
      attr(it.pulse, 'cy', (cy + dy * pr).toFixed(1));
      attr(it.pulse, 'r', (8 * u).toFixed(2));
      set(it.pulse, 'opacity', show ? Math.sin(Math.PI * clamp(run / 0.7)).toFixed(3) : '0');
    });
  }
}
