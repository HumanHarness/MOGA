// <shutter-wipe>: a transition, placed over the whole frame on top of both shots and centred on the cut. It covers the
// outgoing shot, the shots change underneath at its middle, and it uncovers the incoming one, always mechanically
// (starting slow, stopping hard), never by fading. Five ways:
// - bars: bars of uneven height slam across one after another until the frame is ink, a small label shows on the ink,
//   then the bars carry on off the other side.
// - blinds: slats close from the top and the bottom and meet in the middle, a label, then they open again.
// - panel: one flat panel slides in from the left, holds with a label (a chapter's number), and slides off to the right.
// - sweep: a slanted band in the accent with a magenta and a green edge sweeps across, wiping the outgoing shot away
//   behind it to bare paper (the screen frame stays).
// - iris: the paper closes in from the edges to a small cut-corner window outlined in the accent; at the cut the
//   window shows the incoming shot and opens out to the whole frame.
// Seeded, so every render matches.
import { baseCss, clamp, decode, font, h, MECH, palette, rng, s, set, attr, text, themeOf, type Ctx, type Look, weightVars, weightCss } from './kit.ts';

type Props = Look & {
  style: 'bars' | 'blinds' | 'panel' | 'sweep' | 'iris';
  bars: number;
  palette: 'ink' | 'accent' | 'mix' | 'paper';
  direction: 'left' | 'right';
  label: string;
  seed: number;
  hold: number;
  spread: number;
  progress: number;
};

/** The inner border the screen frame draws: a sweep or an iris clears only inside it, so the frame stays. */
const INSET = 48;

export default class ShutterWipe extends HTMLElement {
  private q?: {
    root: HTMLElement;
    bars: HTMLElement;
    svg: SVGElement;
    paper: SVGElement;
    edge: SVGElement;
    rim: SVGElement;
    band: HTMLElement;
    label: HTMLElement;
  };

  private build() {
    const bars = h('div', 'bars');
    const paper = s('path', { 'fill-rule': 'evenodd' });
    const rim = s('path', { fill: 'none' });
    const edge = s('path', { fill: 'none' });
    const svg = s('svg', { width: '100%', height: '100%' }, paper, rim, edge);
    const band = h('div', 'band', h('i'), h('i'), h('i'));
    const label = h('div', 'label');
    const root = h('div', 'root', bars, svg, band, label);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('shutter-wipe') +
          `
        shutter-wipe .root { position: absolute; inset: 0; overflow: hidden; }
        shutter-wipe .bars, shutter-wipe .band { position: absolute; inset: 0; }
        shutter-wipe .bars i, shutter-wipe .band i { position: absolute; display: block; }
        shutter-wipe svg { position: absolute; inset: 0; overflow: visible; }
        shutter-wipe .label { position: absolute; white-space: pre; font-weight: ${weightCss('bold')}; font-stretch: 125%; letter-spacing: 0.14em; text-transform: uppercase; }
      `,
      ),
      root,
    );
    this.q = { root, bars, svg, paper, edge, rim, band, label };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.q) this.build();
    const q = this.q!;
    const W = ctx.width || 1920,
      H = ctx.height || 1080;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const style = p.style ?? 'bars';
    const r = rng(Math.round(p.seed ?? 11) + 1);

    // progress: 0 → 1 covers, 1 → 2 uncovers; -1 runs on the element's own clock, covered (and cut) at its middle
    let pr = p.progress ?? -1;
    if (pr < 0) {
      const D = Number.isFinite(ctx.duration) && ctx.duration > 0 ? ctx.duration : 0.9;
      const hold = clamp(p.hold ?? 0.12, 0, D / 2);
      const half = (D - hold) / 2;
      pr = t < half ? t / half : t < half + hold ? 1 : 1 + (t - half - hold) / half;
    }
    pr = clamp(pr, 0, 2);
    const ink = p.palette === 'accent' ? c.signal : p.palette === 'paper' ? c.paper : c.bar;
    const onInk = p.palette === 'accent' ? c.onSignal : c.signal;

    set(q.bars, 'display', style === 'bars' || style === 'blinds' || style === 'panel' ? 'block' : 'none');
    set(q.svg, 'display', style === 'iris' || style === 'sweep' ? 'block' : 'none');
    set(q.band, 'display', style === 'sweep' ? 'block' : 'none');

    // the slabs: [left, top, width, height, colour]
    const slabs: [number, number, number, number, string][] = [];
    let covered = false;
    if (style === 'bars') {
      const n = Math.max(2, Math.min(24, Math.round(p.bars ?? 9)));
      const hs = Array.from({ length: n }, () => 0.4 + r());
      const sum = hs.reduce((a, b) => a + b, 0);
      const spread = clamp(p.spread ?? 0.4, 0, 0.8);
      const din = Array.from({ length: n }, () => r() * spread);
      const dout = Array.from({ length: n }, () => r() * spread);
      const accentAt = new Set([Math.floor(r() * n), Math.floor(r() * n)]);
      const fromRight = (p.direction ?? 'left') === 'left';
      let y = 0;
      hs.forEach((hh, i) => {
        const bh = (hh / sum) * H;
        const cin = MECH(clamp((pr - din[i]!) / (1 - din[i]!)));
        const cout = MECH(clamp((pr - 1 - dout[i]!) / (1 - dout[i]!)));
        let a = (1 - cin) * W,
          b = W - cout * W;
        if (!fromRight) [a, b] = [W - b, W - a];
        slabs.push([a, Math.floor(y), Math.max(0, b - a + 1), Math.ceil(bh) + 1, p.palette === 'mix' && accentAt.has(i) ? c.signal : ink]);
        y += bh;
      });
      covered = pr > 0.97 && pr < 1 + Math.min(...dout) + 0.02;
    } else if (style === 'blinds') {
      // three slats a half: the outer ones lead, the inner ones follow, so the edge meeting in the middle is ragged
      const per = 3;
      const half = H / 2;
      for (const top of [true, false]) {
        for (let i = 0; i < per; i++) {
          const lag = (i / per) * 0.35 + r() * 0.05;
          const cin = MECH(clamp((pr - lag) / (1 - lag)));
          const cout = MECH(clamp((pr - 1 - lag) / (1 - lag)));
          const sh = half / per;
          // closing: slat i slides from beyond its edge to its place; opening: it slides back out the same way
          const off = (1 - cin + cout) * (half + sh * (per - i));
          const y0 = top ? i * sh - off : H - (i + 1) * sh + off;
          slabs.push([0, Math.floor(y0), W, Math.ceil(sh) + 1, ink]);
        }
      }
      covered = pr > 0.98 && pr < 1.05;
    } else if (style === 'panel') {
      const cin = MECH(clamp(pr));
      const cout = MECH(clamp(pr - 1));
      const a = cout * W,
        b = cin * W;
      slabs.push([a, 0, Math.max(0, b - a), H, ink]);
      covered = pr > 0.9 && pr < 1.15;
    }
    if (q.bars.childElementCount !== slabs.length) q.bars.replaceChildren(...slabs.map(() => h('i')));
    slabs.forEach(([x, y, w, hh, col], i) => {
      const e = q.bars.children[i] as HTMLElement;
      set(e, 'left', `${x.toFixed(2)}px`);
      set(e, 'top', `${y.toFixed(2)}px`);
      set(e, 'width', `${w.toFixed(2)}px`);
      set(e, 'height', `${hh.toFixed(2)}px`);
      set(e, 'background', col);
    });

    const X0 = INSET,
      Y0 = INSET,
      X1 = W - INSET,
      Y1 = H - INSET;
    const frame = `M${X0},${Y0}H${X1}V${Y1}H${X0}Z`;
    if (style === 'iris') {
      // the window: wide, cut at two corners; it closes to its smallest at the cut and opens out past the frame after
      const kc = MECH(clamp(pr)),
        ko = MECH(clamp(pr - 1));
      const minW = 150,
        minH = 64;
      const big = Math.hypot(W, H) * 1.15;
      const ww = pr <= 1 ? big + (minW - big) * kc : minW + (big - minW) * ko;
      const wh = ww * (minH / minW);
      const cx = W / 2,
        cy = H / 2;
      const x0 = cx - ww / 2,
        x1 = cx + ww / 2,
        y0 = cy - wh / 2,
        y1 = cy + wh / 2;
      const cc = wh * 0.28;
      const win = `M${x0 + cc},${y0}H${x1}V${y1 - cc}L${x1 - cc},${y1}H${x0}V${y0 + cc}Z`;
      attr(q.paper, 'd', `${frame}${win}`);
      attr(q.paper, 'fill', c.paper);
      attr(q.rim, 'd', win);
      attr(q.rim, 'stroke', c.signal);
      attr(q.rim, 'stroke-width', 8);
      attr(q.edge, 'd', win);
      attr(q.edge, 'stroke', c.bar);
      attr(q.edge, 'stroke-width', 2);
      const shown = ww < Math.hypot(W, H);
      for (const e of [q.rim, q.edge]) attr(e, 'display', shown ? 'inline' : 'none');
      attr(q.paper, 'display', pr > 0 && pr < 2 ? 'inline' : 'none');
    } else if (style === 'sweep') {
      // the band crosses the whole frame over the transition; until the cut, behind it there is only paper (the
      // outgoing shot wiped away), after it the incoming shot builds up behind the band as it leaves
      const bw = W * 0.075,
        lean = H * 0.16;
      const x = -bw - lean + (W + 2 * bw + 2 * lean) * MECH(clamp(pr / 2));
      const bandOn = pr > 0 && pr < 2;
      const wiping = pr > 0 && pr < 1;
      attr(q.paper, 'd', wiping ? `M${X0},${Y0}H${clamp(x + lean, X0, X1)}L${clamp(x, X0, X1)},${Y1}H${X0}Z` : '');
      attr(q.paper, 'fill', c.paper);
      attr(q.paper, 'display', wiping ? 'inline' : 'none');
      for (const e of [q.rim, q.edge]) attr(e, 'display', 'none');
      const strips: [number, number, string][] = [
        [0, 0.18, c.tri[0]!],
        [0.18, 0.82, c.signal],
        [0.82, 1, c.tri[2]!],
      ];
      [...q.band.children].forEach((e, i) => {
        const [a, b, col] = strips[i]!;
        const l = x + bw * a,
          w = bw * (b - a);
        const el = e as HTMLElement;
        set(el, 'display', bandOn ? 'block' : 'none');
        set(el, 'left', `${l.toFixed(2)}px`);
        set(el, 'top', '0px');
        set(el, 'width', `${(w + lean + 1).toFixed(2)}px`);
        set(el, 'height', `${H}px`);
        set(el, 'background', col);
        set(el, 'clipPath', `polygon(${lean.toFixed(1)}px 0, ${(lean + w + 1).toFixed(1)}px 0, ${(w + 1).toFixed(1)}px 100%, 0 100%)`);
      });
    }

    // the label: on the ink while it covers, decoding in
    const label = p.label ?? '';
    const showLabel = !!label && covered && (style === 'bars' || style === 'blinds' || style === 'panel');
    set(q.label, 'display', showLabel ? 'block' : 'none');
    if (showLabel) {
      const panel = style === 'panel';
      set(q.label, 'color', panel ? (p.palette === 'accent' ? c.onSignal : c.barText) : onInk);
      set(q.label, 'fontSize', font(ctx, panel ? 'lead' : 'label'));
      set(q.label, 'left', panel ? `${(W * 0.2).toFixed(0)}px` : '50%');
      set(q.label, 'top', '50%');
      set(q.label, 'transform', panel ? 'translateY(-50%)' : 'translate(-50%, -50%)');
      const k = pr >= 1 ? 1 : clamp((pr - 0.9) / 0.1);
      text(q.label, decode(label, k, ctx.frame, 7));
    }
  }
}
