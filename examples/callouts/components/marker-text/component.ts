// <marker-text>: a line of text, then a hand marks the words that matter, one after another: a highlighter sweeps
// behind them, a pen underlines them, loops a circle round them, or strikes them through. The strokes wobble like a
// hand's (the same every render). Keyframe `focus` to push it back.
import { FADE, GROW, LEAVE, attr, baseCss, clamp, h, hash, leaveAt, s, set, stageAt, type Ctx } from './note.ts';

type Style = 'highlight' | 'underline' | 'circle' | 'strike';
type Props = {
  text: string;
  marks: string;
  style: Style;
  size: number;
  align: 'center' | 'left';
  start: number;
  gap: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** The text cut into runs, each either plain or the i-th mark: marks are found left to right, each after the last. */
export function runsOf(text: string, marks: string[]): { text: string; mark: number }[] {
  const runs: { text: string; mark: number }[] = [];
  let at = 0;
  marks.forEach((m, i) => {
    if (!m) return;
    const k = text.indexOf(m, at);
    if (k < 0) return;
    if (k > at) runs.push({ text: text.slice(at, k), mark: -1 });
    runs.push({ text: m, mark: i });
    at = k + m.length;
  });
  if (at < text.length) runs.push({ text: text.slice(at), mark: -1 });
  return runs;
}

/** The marks named, in order: "faster, cheaper" → ["faster", "cheaper"]. */
export const marksOf = (marks: string) =>
  String(marks ?? '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

/** A hand-drawn stroke for a mark over a box (x, y, w, h in px), the same every render for the same seed. */
export function strokeOf(style: Style, x: number, y: number, w: number, hh: number, seed: number): string {
  const j = (n: number, amp: number) => (hash(seed, n) - 0.5) * 2 * amp;
  const f = (v: number) => v.toFixed(1);
  if (style === 'underline') {
    const by = y + hh * 0.96;
    const a = hh * 0.06;
    return `M${f(x - hh * 0.04)},${f(by + j(1, a))} C${f(x + w * 0.3)},${f(by + a * 1.4 + j(2, a))} ${f(x + w * 0.65)},${f(by - a + j(3, a))} ${f(x + w + hh * 0.06)},${f(by + j(4, a) - a * 0.6)}`;
  }
  if (style === 'strike') {
    const my = y + hh * 0.56;
    return `M${f(x - hh * 0.06)},${f(my + j(1, hh * 0.05))} C${f(x + w * 0.35)},${f(my - hh * 0.06)} ${f(x + w * 0.7)},${f(my + hh * 0.04)} ${f(x + w + hh * 0.08)},${f(my + j(2, hh * 0.05) - hh * 0.03)}`;
  }
  if (style === 'circle') {
    // an open loop, a little wider than the word, starting top-left and overshooting where it began
    const cx = x + w / 2,
      cy = y + hh * 0.54,
      rx = w / 2 + hh * 0.12,
      ry = hh * 0.5;
    const pts: string[] = [];
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const a = -2.3 + (i / n) * (Math.PI * 2 + 0.55);
      const wob = 1 + j(10 + i, 0.02) + (i / n) * 0.035;
      pts.push(`${f(cx + Math.cos(a) * rx * wob)},${f(cy + Math.sin(a) * ry * wob)}`);
    }
    return `M${pts[0]} L${pts.slice(1).join(' ')}`;
  }
  // highlight: a band behind the word, slightly skewed, its ends a little ragged
  const pts = bandOf(x, y, w, hh, seed);
  return `M${pts.map(([px, py]) => `${f(px)},${f(py)}`).join(' L')} Z`;
}

/** The highlighter band's four corners over a word's box (clockwise from top-left), the same every render. */
export function bandOf(x: number, y: number, w: number, hh: number, seed: number): [number, number][] {
  const j = (n: number, amp: number) => (hash(seed, n) - 0.5) * 2 * amp;
  const t = y + hh * 0.18 + j(1, hh * 0.04),
    b = y + hh * 1.02 + j(2, hh * 0.04);
  const l = x - hh * 0.1,
    r = x + w + hh * 0.1;
  return [
    [l + j(3, hh * 0.05), t + hh * 0.03],
    [r + j(4, hh * 0.05), t - hh * 0.02],
    [r + j(5, hh * 0.06), b - hh * 0.04],
    [l + j(6, hh * 0.06), b],
  ];
}

export default class MarkerText extends HTMLElement {
  private p?: {
    stage: HTMLElement;
    block: HTMLElement;
    line: HTMLElement;
    svg: SVGElement;
    spans: HTMLElement[];
    pens: SVGElement[];
    bands: { clip: HTMLElement; band: HTMLElement }[];
  };
  private shown = '';

  build(p: Props) {
    const marks = marksOf(p.marks);
    const runs = runsOf(p.text, marks);
    const svg = s('svg', { class: 'marks' });
    const spans: HTMLElement[] = [];
    const line = h('div', 'line');
    for (const r of runs) {
      if (r.mark < 0) line.append(r.text);
      else {
        const sp = h('span', 'mk', r.text);
        spans.push(sp);
        line.append(sp);
      }
    }
    // a pen stroke per mark over the text, and a highlighter band per mark under it: a painted box (not SVG), so the
    // render checks see the surface the word sits on
    const pens = spans.map(() => {
      const pen = s('path', { class: 'pen', fill: 'none' });
      svg.append(pen);
      return pen;
    });
    const bands = spans.map(() => {
      const band = h('div', 'band');
      return { clip: h('div', 'abs clip', band), band };
    });
    const block = h('div', 'block', ...bands.map((b) => b.clip), line, svg);
    const stage = h('div', 'stage', block);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('marker-text') +
          `
        marker-text .block { position: absolute; left: 10%; right: 10%; top: 50%; }
        marker-text .line { position: relative; font-weight: 700; line-height: 1.18; letter-spacing: -0.015em; text-wrap: balance; white-space: pre-wrap; }
        marker-text .mk { position: relative; }
        marker-text svg { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; }
        marker-text .clip { overflow: hidden; }
        marker-text .band { position: absolute; left: 0; top: 0; background: var(--md-sys-color-tertiary-container); }
        marker-text .pen { stroke: var(--md-sys-color-primary); stroke-linecap: round; stroke-linejoin: round; }
      `,
      ),
      stage,
    );
    this.p = { stage, block, line, svg, spans, pens, bands };
    this.shown = JSON.stringify([p.text, p.marks]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.text, p.marks])) this.build(p);
    const P = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = Math.max(0.25, Math.min(W / 1920, H / 1080));
    set(this, 'fontSize', `${u}px`);
    const n = [...p.text].length;
    const size = p.size > 0 ? p.size : n <= 16 ? 150 : n <= 28 ? 120 : n <= 44 ? 92 : 72;
    set(P.line, 'fontSize', `${size * u}px`);
    set(P.line, 'textAlign', p.align === 'left' ? 'left' : 'center');
    // centred on the box's middle: measure the static line (it never moves while it is measured)
    const bh = P.line.offsetHeight;
    set(P.block, 'marginTop', `${-bh / 2}px`);
    attr(P.svg, 'width', P.line.offsetWidth);
    attr(P.svg, 'height', bh);

    const each = Math.max(0.2, p.gap || 0.6);
    const s0 = p.start;
    const firstMark = s0 + 0.55;
    const landed = firstMark + each * Math.max(0, P.spans.length - 1) + 0.8;
    const out = leaveAt(ctx, landed, p.hold);
    const l = stageAt(P.stage, null, t, p.start, landed, out, p.exit, p.focus, u, ctx);

    // the line rises in first; the bands ride with it
    const r = clamp(ctx.ease(GROW, t - s0, 0.8));
    const rise = `translateY(${((1 - r) * 0.25).toFixed(4)}em)`;
    set(P.line, 'transform', rise);
    set(P.line, 'opacity', clamp(ctx.ease(FADE, t - s0)).toFixed(3));

    const pen = p.style !== 'highlight';
    P.spans.forEach((sp, i) => {
      const x = sp.offsetLeft,
        y = sp.offsetTop,
        w = sp.offsetWidth,
        hh = sp.offsetHeight;
      const stroke = P.pens[i]!;
      const { clip, band } = P.bands[i]!;
      const at = firstMark + i * each;
      // the hand takes longer over a longer mark, but never drags
      const dur = Math.min(0.9, 0.35 + w / (size * u * 8));
      const k = clamp(ctx.ease({ curve: 'inOut(2)', dur }, t - at));
      const gone = l > 0 ? clamp(ctx.ease(LEAVE, t - out)) : 0;
      if (pen) {
        attr(stroke, 'd', strokeOf(p.style, x, y, w, hh, i + 1));
        attr(stroke, 'stroke-width', (size * u * (p.style === 'circle' ? 0.06 : 0.075)).toFixed(2));
        const len = (stroke as SVGPathElement).getTotalLength();
        attr(stroke, 'stroke-dasharray', `${len.toFixed(1)} ${(len + 2).toFixed(1)}`);
        attr(stroke, 'stroke-dashoffset', (len * (1 - k)).toFixed(1));
        set(stroke, 'opacity', k > 0 ? (1 - gone).toFixed(3) : '0');
        set(clip, 'display', 'none');
        set(sp, 'color', '');
      } else {
        attr(stroke, 'd', '');
        // the band: its ragged corners as a clip-path on a painted box, swept left to right by its holder's width
        const pts = bandOf(x, y, w, hh, i + 1);
        const bx = Math.min(...pts.map((q) => q[0])),
          by = Math.min(...pts.map((q) => q[1]));
        const bw = Math.max(...pts.map((q) => q[0])) - bx,
          bht = Math.max(...pts.map((q) => q[1])) - by;
        set(clip, 'display', k > 0 ? '' : 'none');
        set(clip, 'left', `${bx}px`);
        set(clip, 'top', `${by}px`);
        set(clip, 'height', `${bht}px`);
        set(clip, 'width', `${(bw * k).toFixed(1)}px`);
        set(clip, 'transform', rise);
        set(band, 'width', `${bw}px`);
        set(band, 'height', `${bht}px`);
        set(band, 'clipPath', `polygon(${pts.map(([px, py]) => `${(px - bx).toFixed(1)}px ${(py - by).toFixed(1)}px`).join(', ')})`);
        // the word takes the band's ink colour as the band sweeps under it, so it reads on it in any scheme
        set(sp, 'color', k > 0 ? `color-mix(in srgb, var(--md-sys-color-on-tertiary-container) ${(k * 100).toFixed(1)}%, var(--md-sys-color-on-surface))` : '');
      }
    });
  }
}
