// <step-flow>: a process as numbered steps in a row. The steps arrive left to right, unlit; then the flow runs: the
// line fills from one step to the next and each step lights up as it is reached, its number springing. Keyframe
// `active` (0 for the first step, 1 for the second…) to light them on the beats of the voice instead of on a clock,
// and `focus` to push it back.
import { FADE, POP, baseCss, clamp, h, leaveAt, set, stageAt, text, type Ctx } from './note.ts';

type Props = {
  steps: string;
  every: number;
  active: number;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** The steps as written: "Write, Render: in the cloud, Share" → labels, each with the detail after its colon. */
export function stepsOf(steps: string): { label: string; detail: string }[] {
  return String(steps ?? '')
    .split(/,|\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const at = s.indexOf(':');
      return at < 0 ? { label: s, detail: '' } : { label: s.slice(0, at).trim(), detail: s.slice(at + 1).trim() };
    });
}

/** How far the flow has run at time s since it began: -1 before the first step lights, n - 1 once the last has; each
 * step takes `each` seconds to reach, on an in-out curve, so the line glides between steps. */
export function progressAt(n: number, s: number, each: number, ease: (s: number, dur: number) => number): number {
  let p = -1;
  for (let i = 0; i < n; i++) p += Math.min(1, Math.max(0, ease(s - i * each, i === 0 ? 0.25 : Math.min(0.6, each * 0.7))));
  return p;
}

type Step = { node: HTMLElement; num: HTMLElement; label: HTMLElement; detail: HTMLElement; line: HTMLElement | null; fill: HTMLElement | null };

export default class StepFlow extends HTMLElement {
  private p?: { stage: HTMLElement; steps: Step[] };
  private shown = '';

  build(p: Props) {
    const list = stepsOf(p.steps);
    const steps: Step[] = list.map((st, i) => {
      const num = h('span', 'n', String(i + 1));
      const fill = i < list.length - 1 ? h('div', 'fill') : null;
      return {
        node: h('div', 'abs node', num),
        num,
        label: h('div', 'abs label', st.label),
        detail: h('div', 'abs detail', st.detail),
        line: fill ? h('div', 'abs track', fill) : null,
        fill,
      };
    });
    const stage = h('div', 'stage', ...steps.flatMap((s) => [s.line, s.node, s.label, s.detail].filter((e): e is HTMLElement => !!e)));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('step-flow') +
          `
        step-flow .node { border-radius: 50%; box-sizing: border-box; display: grid; place-items: center; font-weight: 700;
          background: var(--md-sys-color-surface-container-highest); color: var(--md-sys-color-on-surface-variant); }
        step-flow .node.on { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
        step-flow .track { background: var(--md-sys-color-surface-container-highest); border-radius: 999px; overflow: hidden; }
        step-flow .fill { height: 100%; background: var(--md-sys-color-primary); transform-origin: left center; }
        step-flow .label { text-align: center; font-weight: 700; color: var(--md-sys-color-on-surface); white-space: normal; text-wrap: balance; }
        step-flow .detail { text-align: center; color: var(--md-sys-color-on-surface-variant); white-space: normal; text-wrap: balance; line-height: 1.25; }
        step-flow .detail:empty { display: none; }
      `,
      ),
      stage,
    );
    this.p = { stage, steps };
    this.shown = p.steps;
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== p.steps) this.build(p);
    const P = this.p!;
    const n = P.steps.length;
    const W = ctx.width || 1600;
    const H = ctx.height || 600;
    const u = Math.max(0.25, Math.min(W / 1600, H / 600));
    set(this, 'fontSize', `${u}px`);
    const col = W / Math.max(1, n);
    const d = Math.min(150 * u, col * 0.42);
    const labelPx = 56 * u,
      detailPx = 38 * u;
    const hasDetail = stepsOf(p.steps).some((s) => s.detail);
    const blockH = d + 28 * u + labelPx * 1.2 + (hasDetail ? 12 * u + detailPx * 1.25 * 2 : 0);
    const top = (H - blockH) / 2;
    const cy = top + d / 2;

    const every = Math.max(0.3, p.every || 0.8);
    const s0 = p.start;
    const arrive = (i: number) => s0 + i * 0.1;
    const runAt = s0 + 0.2 + n * 0.1 + 0.35;
    const keyed = p.active >= 0;
    const landed = keyed ? s0 + 1 : runAt + every * (n - 1) + 0.6;
    const out = leaveAt(ctx, landed, p.hold);
    stageAt(P.stage, null, t, p.start, landed, out, p.exit, p.focus, u, ctx);
    const prog = keyed ? Math.min(n - 1, p.active) : progressAt(n, t - runAt, every, (s, dur) => ctx.ease({ curve: 'inOut(2)', dur }, s));

    P.steps.forEach((st, i) => {
      const cx = col * (i + 0.5);
      // arriving: each step pops in unlit, left to right
      const a = Math.max(0, ctx.ease(POP, t - arrive(i)));
      const fa = clamp(ctx.ease(FADE, t - arrive(i)));
      // lit: the number springs as the flow reaches it
      const lit = prog >= i - 0.001;
      const litAt = keyed ? -Infinity : runAt + i * every + (i === 0 ? 0.25 : Math.min(0.6, every * 0.7));
      const spring = lit && !keyed ? Math.max(0, ctx.ease(POP, t - litAt + 0.12)) : 1;
      st.node.classList.toggle('on', lit);
      set(st.node, 'left', `${cx - d / 2}px`);
      set(st.node, 'top', `${cy - d / 2}px`);
      set(st.node, 'width', `${d}px`);
      set(st.node, 'height', `${d}px`);
      set(st.node, 'fontSize', `${d * 0.46}px`);
      set(st.node, 'transform', `scale(${(a * (lit ? 0.88 + 0.12 * spring : 1)).toFixed(4)})`);
      set(st.node, 'opacity', fa.toFixed(3));
      set(st.label, 'left', `${cx - col * 0.48}px`);
      set(st.label, 'width', `${col * 0.96}px`);
      set(st.label, 'top', `${cy + d / 2 + 28 * u}px`);
      set(st.label, 'fontSize', `${labelPx}px`);
      set(st.label, 'opacity', (fa * (lit ? 1 : 0.62)).toFixed(3));
      set(st.detail, 'left', `${cx - col * 0.46}px`);
      set(st.detail, 'width', `${col * 0.92}px`);
      set(st.detail, 'top', `${cy + d / 2 + 28 * u + labelPx * 1.2 + 12 * u}px`);
      set(st.detail, 'fontSize', `${detailPx}px`);
      set(st.detail, 'opacity', clamp(ctx.ease(FADE, t - arrive(i) - 0.15)).toFixed(3));
      text(st.num, String(i + 1));
      if (st.line && st.fill) {
        const gap = 18 * u;
        const x0 = cx + d / 2 + gap,
          x1 = cx + col - d / 2 - gap;
        set(st.line, 'left', `${x0}px`);
        set(st.line, 'top', `${cy - 4 * u}px`);
        set(st.line, 'height', `${8 * u}px`);
        set(st.line, 'width', `${Math.max(0, x1 - x0)}px`);
        set(st.line, 'opacity', clamp(ctx.ease(FADE, t - arrive(i) - 0.1)).toFixed(3));
        set(st.fill, 'transform', `scaleX(${clamp(prog - i).toFixed(4)})`);
      }
    });
  }
}
