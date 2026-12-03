// <arrow-note>: a note and a hand-drawn arrow to what it is about. The note pops in where it is placed, then a curved
// arrow draws from its edge toward the target, stopping just short, and its head flicks on at the end. Points are in
// frame pixels, so it sits over a screenshot, a chart or a shot. Keyframe the target (`tx`, `ty`) to point somewhere
// else and `focus` to push it back.
import { FADE, LEAVE, POP, attr, baseCss, clamp, h, hash, leaveAt, mix, s, set, stageAt, text, type Ctx } from './note.ts';

type Props = {
  text: string;
  tx: number;
  ty: number;
  lx: number;
  ly: number;
  bend: number;
  look: 'plain' | 'pill';
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** Where an arrow from a box (centre cx, cy; half sizes hw, hh) toward a point leaves the box, a margin outside it. */
export function edgeToward(cx: number, cy: number, hw: number, hh: number, px: number, py: number, margin: number): [number, number] {
  const dx = px - cx,
    dy = py - cy;
  const k = 1 / Math.max(Math.abs(dx) / Math.max(1, hw), Math.abs(dy) / Math.max(1, hh), 1e-6);
  const len = Math.hypot(dx, dy) || 1;
  return [cx + dx * k + (dx / len) * margin, cy + dy * k + (dy / len) * margin];
}

/** The arrow's curve from a to b, bent sideways by `bend` (−1 to 1) of a third of its length: [path, control point]. */
export function arcOf(ax: number, ay: number, bx: number, by: number, bend: number): { d: string; c: [number, number] } {
  const mx = (ax + bx) / 2,
    my = (ay + by) / 2;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len,
    ny = (bx - ax) / len;
  const c: [number, number] = [mx + nx * bend * len * 0.35, my + ny * bend * len * 0.35];
  return { d: `M${ax.toFixed(1)},${ay.toFixed(1)} Q${c[0].toFixed(1)},${c[1].toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`, c };
}

export default class ArrowNote extends HTMLElement {
  private p?: { stage: HTMLElement; note: HTMLElement; svg: SVGElement; shaft: SVGElement; head: SVGElement };

  build() {
    const note = h('div', 'abs note');
    const svg = s('svg', { class: 'abs' });
    const shaft = s('path', { class: 'ink', fill: 'none' });
    const head = s('path', { class: 'ink', fill: 'none' });
    svg.append(shaft, head);
    const stage = h('div', 'stage', svg, note);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('arrow-note') +
          `
        arrow-note svg { left: 0; top: 0; overflow: visible; }
        arrow-note .ink { stroke: var(--md-sys-color-primary); stroke-linecap: round; stroke-linejoin: round; }
        arrow-note .note { font-weight: 700; line-height: 1.15; letter-spacing: -0.01em; text-align: center; white-space: pre-wrap; text-wrap: balance; transform-origin: 50% 50%; }
        arrow-note[data-look=pill] .note { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); border-radius: 999px; padding: 0.32em 0.8em; }
      `,
      ),
      stage,
    );
    this.p = { stage, note, svg, shaft, head };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = Math.max(0.25, Math.min(W / 1920, H / 1080));
    set(this, 'fontSize', `${u}px`);
    this.dataset.look = p.look === 'pill' ? 'pill' : 'plain';
    text(P.note, p.text);
    set(P.note, 'fontSize', `${64 * u}px`);
    set(P.note, 'maxWidth', `${620 * u}px`);
    attr(P.svg, 'width', W);
    attr(P.svg, 'height', H);
    // the note is centred on (lx, ly); measured while it is still (its pop is a transform)
    const nw = P.note.offsetWidth,
      nh = P.note.offsetHeight;
    const lx = p.lx * u,
      ly = p.ly * u,
      tx = p.tx * u,
      ty = p.ty * u;
    set(P.note, 'left', `${lx - nw / 2}px`);
    set(P.note, 'top', `${ly - nh / 2}px`);

    const [ax, ay] = edgeToward(lx, ly, nw / 2, nh / 2, tx, ty, 22 * u);
    // stop short of the target, so the arrow points at it rather than covering it
    const dist = Math.hypot(tx - ax, ty - ay) || 1;
    const stop = Math.min(28 * u, dist * 0.2);
    const bx = tx - ((tx - ax) / dist) * stop,
      by = ty - ((ty - ay) / dist) * stop;
    const bend = Number.isFinite(p.bend) ? p.bend : 0.4;
    // a hand never draws a perfect arc: a small fixed wobble in the bend
    const { d, c } = arcOf(ax, ay, bx, by, bend + (hash(Math.round(tx), Math.round(ty)) - 0.5) * 0.08);
    attr(P.shaft, 'd', d);
    const sw = (7 * u).toFixed(2);
    attr(P.shaft, 'stroke-width', sw);
    attr(P.head, 'stroke-width', sw);
    // the head: two strokes back along the curve's direction at its end
    const ang = Math.atan2(by - c[1], bx - c[0]);
    const hl = 34 * u;
    const h1 = [bx - Math.cos(ang - 0.5) * hl, by - Math.sin(ang - 0.5) * hl];
    const h2 = [bx - Math.cos(ang + 0.5) * hl, by - Math.sin(ang + 0.5) * hl];
    attr(P.head, 'd', `M${h1[0]!.toFixed(1)},${h1[1]!.toFixed(1)} L${bx.toFixed(1)},${by.toFixed(1)} L${h2[0]!.toFixed(1)},${h2[1]!.toFixed(1)}`);

    const s0 = p.start;
    const drawAt = s0 + 0.35;
    const drawDur = clamp(0.45 + dist / (2400 * u), 0.45, 0.9);
    const landed = drawAt + drawDur + 0.3;
    const out = leaveAt(ctx, landed, p.hold);
    stageAt(P.stage, null, t, p.start, landed, out, false, p.focus, u, ctx);
    const l = p.exit && t > out ? clamp(ctx.ease(LEAVE, t - out)) : 0;

    const pop = Math.max(0, ctx.ease(POP, t - s0));
    set(P.note, 'transform', `scale(${(mix(0.6, 1, pop) * (1 - l * 0.2)).toFixed(4)})`);
    set(P.note, 'opacity', (clamp(ctx.ease(FADE, t - s0)) * (1 - l)).toFixed(3));
    // the shaft draws at a hand's pace; leaving, it retracts toward the note
    const k = clamp(ctx.ease({ curve: 'inOut(2)', dur: drawDur }, t - drawAt)) * (1 - l);
    const len = (P.shaft as SVGPathElement).getTotalLength();
    attr(P.shaft, 'stroke-dasharray', `${len.toFixed(1)} ${(len + 2).toFixed(1)}`);
    attr(P.shaft, 'stroke-dashoffset', (len * (1 - k)).toFixed(1));
    set(P.shaft, 'opacity', k > 0.001 ? '1' : '0');
    // the head flicks on as the shaft arrives
    const hk = clamp(ctx.ease({ curve: 'out(3)', dur: 0.18 }, t - drawAt - drawDur * 0.9)) * (1 - l);
    const hlen = 2 * hl;
    attr(P.head, 'stroke-dasharray', `${hlen.toFixed(1)} ${(hlen + 2).toFixed(1)}`);
    attr(P.head, 'stroke-dashoffset', (hlen * (1 - hk)).toFixed(1));
    set(P.head, 'opacity', hk > 0.001 ? '1' : '0');
  }
}
