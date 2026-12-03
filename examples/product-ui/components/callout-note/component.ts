// <callout-note>: an annotation that points at something: a dot pops on the target, a line draws out from it, and a label
// lands at the line's end. The target pulses softly while it is shown; everything folds away over the last 0.35 s.
// Put it over the whole frame and give the target (tx, ty) and the label's anchor (lx, ly) in its pixels; both keyable.
import { POP, baseCss, clamp, h, set, type Ctx } from './ui.ts';

type Props = { text: string; tx: number; ty: number; lx: number; ly: number; look: 'pill' | 'card' | 'tag'; accent: string; size: number; pulse: boolean };

const DRAW = { curve: 'outQuart', dur: 0.5 };
const FADE = { curve: 'inOutCubic', dur: 0.35 };

export default class Callout extends HTMLElement {
  private p?: { svg: SVGSVGElement; line: SVGLineElement; dot: HTMLElement; halo: HTMLElement; label: HTMLElement };

  build() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
    const line = document.createElementNS(NS, 'line') as SVGLineElement;
    line.setAttribute('stroke-linecap', 'round');
    svg.append(line);
    const halo = h('i', 'halo');
    const dot = h('i', 'dot');
    const label = h('div', 'label');
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('callout-note') +
          `
        callout-note { overflow: visible; }
        callout-note svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
        callout-note .dot, callout-note .halo { position: absolute; left: 0; top: 0; border-radius: 50%; display: block; will-change: transform; }
        callout-note .label { position: absolute; left: 0; top: 0; white-space: nowrap; font-weight: 600; will-change: transform; font-family: var(--md-sys-typescale-title-medium-font, system-ui, sans-serif); }
        callout-note[data-look=pill] .label { color: var(--c-on); border-radius: 999px; }
        callout-note[data-look=card] .label { background: var(--md-sys-color-surface-container-highest); color: var(--md-sys-color-on-surface); box-shadow: 0 0 0 1px var(--md-sys-color-outline-variant), 0 10px 28px rgba(0,0,0,.18); }
        callout-note[data-look=tag] .label { background: transparent; color: var(--md-sys-color-on-surface); }
      `,
      ),
      svg,
      halo,
      dot,
      label,
    );
    this.p = { svg, line, dot, halo, label };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { line, dot, halo, label } = this.p!;
    const look = p.look || 'pill';
    if (this.dataset.look !== look) this.dataset.look = look;
    const u = clamp(p.size ?? 1, 0.4, 4) * (ctx.height ? Math.max(0.6, ctx.height / 1080) : 1);
    const accent = p.accent || 'var(--md-sys-color-primary)';
    const onAccent = p.accent ? '#fff' : 'var(--md-sys-color-on-primary)';
    this.style.setProperty('--c-on', onAccent);
    const tx = p.tx ?? 0;
    const ty = p.ty ?? 0;
    const lx = p.lx ?? tx + 200;
    const ly = p.ly ?? ty - 120;
    const out = Number.isFinite(ctx.duration) ? clamp(ctx.ease(FADE, t - (ctx.duration - 0.35))) : 0;
    // the dot pops, the line draws from it, the label lands at the end
    const kd = ctx.ease(POP, t);
    const kl = clamp(ctx.ease(DRAW, t - 0.12));
    const kb = ctx.ease(POP, t - 0.42);
    const R = 7 * u;
    set(dot, 'width', `${(2 * R).toFixed(2)}px`);
    set(dot, 'height', `${(2 * R).toFixed(2)}px`);
    set(dot, 'background', accent);
    set(dot, 'boxShadow', `0 0 0 ${(3 * u).toFixed(2)}px var(--md-sys-color-surface)`);
    set(dot, 'transform', `translate(${(tx - R).toFixed(2)}px, ${(ty - R).toFixed(2)}px) scale(${Math.max(0, kd * (1 - out)).toFixed(4)})`);
    // a soft pulse every 1.6 s once it has landed
    const ph = p.pulse === false || t < 0.5 ? 1 : ((t - 0.5) % 1.6) / 1.6;
    const hr = R * (1 + 2.6 * ctx.ease({ curve: 'outQuart', dur: 1 }, ph));
    set(halo, 'width', `${(2 * hr).toFixed(2)}px`);
    set(halo, 'height', `${(2 * hr).toFixed(2)}px`);
    set(halo, 'background', accent);
    set(halo, 'transform', `translate(${(tx - hr).toFixed(2)}px, ${(ty - hr).toFixed(2)}px)`);
    set(halo, 'opacity', (0.35 * (1 - ph) * (1 - out)).toFixed(3));
    // the line stops short of the dot and of the label
    const dx = lx - tx;
    const dy = ly - ty;
    const len = Math.hypot(dx, dy) || 1;
    const gap = R * 1.6;
    const x0 = tx + (dx / len) * gap;
    const y0 = ty + (dy / len) * gap;
    const k = kl * (1 - out);
    line.setAttribute('x1', x0.toFixed(2));
    line.setAttribute('y1', y0.toFixed(2));
    line.setAttribute('x2', (x0 + (lx - x0) * k).toFixed(2));
    line.setAttribute('y2', (y0 + (ly - y0) * k).toFixed(2));
    line.setAttribute('stroke', accent);
    line.setAttribute('stroke-width', (2.5 * u).toFixed(2));
    line.style.opacity = k > 0.001 ? '1' : '0';
    // the label sits beyond the line's end, on the side away from the target
    label.textContent = p.text || '';
    set(label, 'fontSize', `${(28 * u).toFixed(2)}px`);
    set(label, 'padding', look === 'tag' ? '0' : `${(11 * u).toFixed(2)}px ${(look === 'pill' ? 22 : 20) * u}px`);
    set(label, 'borderRadius', look === 'card' ? `${(14 * u).toFixed(2)}px` : '999px');
    if (look === 'pill') set(label, 'background', accent);
    const right = dx >= 0;
    const bw = label.offsetWidth;
    const bh = label.offsetHeight;
    const ax = right ? lx + 6 * u : lx - 6 * u - bw;
    const ay = ly - bh / 2;
    const s = 0.85 + 0.15 * kb;
    set(label, 'transformOrigin', right ? '0% 50%' : '100% 50%');
    set(label, 'transform', `translate(${ax.toFixed(2)}px, ${ay.toFixed(2)}px) scale(${s.toFixed(4)})`);
    set(label, 'opacity', Math.min(clamp((t - 0.42) / 0.15), 1 - out).toFixed(3));
  }
}
