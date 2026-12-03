// <end-card>: the last card of a film. The name rises out of its mask, the call to action springs up on a filled pill
// (its label a beat later), the address fades in under it. Nothing leaves: it holds to the end, the whole card pushing
// in very slowly so the hold is never dead. Keyframe `press` to tap the button (it squishes and its state layer
// shows), e.g. as a cursor clicks it.
import { ARRIVE, FADE, REVEAL, SETTLE, baseCss, clamp, h, isCjk, maskedLine, mix, scaleOf, set, staggerOf, type Ctx } from './motion.ts';

type Props = { title: string; action: string; note: string; start: number; press: number; focus: number };

export default class EndCard extends HTMLElement {
  private p?: { block: HTMLElement; title: HTMLElement; units: HTMLElement[]; button: HTMLElement; label: HTMLElement; note: HTMLElement };
  private shown = '';

  build(p: Props) {
    const { line: title, units } = maskedLine('title', p.title);
    const label = h('span', 'label', p.action);
    const button = h('div', 'button', label);
    const note = h('div', 'note', p.note);
    const block = h('div', 'block', title, ...(p.action ? [button] : []), ...(p.note ? [note] : []));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('end-card') +
          `
        end-card .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 0 10%; }
        end-card .title { font-weight: 800; line-height: 1.06; letter-spacing: -0.025em; text-wrap: balance; }
        end-card .button { position: relative; overflow: hidden; margin-top: 64em; padding: 0 56em; height: 104em; display: flex; align-items: center;
          border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
        end-card .label { position: relative; font-size: 40em; font-weight: 650; letter-spacing: 0.005em; white-space: nowrap; }
        end-card .note { margin-top: 1.3em; font-size: 32em; font-weight: 450; color: var(--md-sys-color-on-surface-variant); }
      `,
      ),
      block,
    );
    this.p = { block, title, units, button, label, note };
    this.shown = JSON.stringify([p.title, p.action, p.note]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.title, p.action, p.note])) this.build(p);
    const { block, title, units, button, label, note } = this.p!;
    const k = scaleOf(ctx);
    set(this, 'fontSize', `${k}px`);
    const n = [...p.title].length;
    set(title, 'fontSize', `${n <= 12 ? 136 : n <= 24 ? 104 : 80}em`);

    const each = staggerOf(units.length, isCjk(p.title));
    const s0 = p.start;
    const titleIn = s0 + each * Math.max(0, units.length - 1) + REVEAL.dur * 0.6;
    const tButton = titleIn;
    const tNote = (p.action ? tButton + 0.3 : titleIn) + 0.05;

    units.forEach((u, i) => {
      const s = t - s0 - i * each;
      set(u, 'transform', `translateY(${((1 - ctx.ease(REVEAL, s)) * 105).toFixed(2)}%)`);
      set(u, 'opacity', clamp(ctx.ease(FADE, s)).toFixed(3));
    });

    if (p.action) {
      // the pill springs up from 0.6 (it swings a little past full size); the label fades in once it is mostly there;
      // press squishes it 6 % and shows its state layer
      const g = ctx.ease(SETTLE, t - tButton);
      const press = clamp(p.press);
      set(button, 'transform', `translateY(${((1 - g) * 24).toFixed(2)}em) scale(${(mix(0.6, 1, g) * (1 - 0.06 * press)).toFixed(4)})`);
      set(button, 'opacity', clamp(ctx.ease(FADE, t - tButton)).toFixed(3));
      set(label, 'opacity', clamp(ctx.ease(FADE, t - tButton - 0.12)).toFixed(3));
      // the state layer: on-primary over the fill, 12 % at a full press (drawn as an inset shadow, so it is not a part
      // of its own that a contrast check would read as the label's ground)
      set(
        button,
        'boxShadow',
        press > 0.001 ? `inset 0 0 0 100em color-mix(in srgb, var(--md-sys-color-on-primary) ${(12 * press).toFixed(1)}%, transparent)` : '',
      );
    }
    if (p.note) {
      const a = ctx.ease(ARRIVE, t - tNote);
      set(note, 'opacity', clamp(ctx.ease(FADE, t - tNote)).toFixed(3));
      set(note, 'transform', `translateY(${((1 - a) * 0.5).toFixed(3)}em)`);
    }

    // the hold: a very slow push in (2 % over 6 s, a sine in and out); focus pushes it back
    const drift = clamp((t - titleIn) / 6);
    const push = 1 + 0.02 * (0.5 - Math.cos(Math.PI * drift) / 2);
    const f = clamp(p.focus);
    set(block, 'transform', `scale(${(push * mix(0.94, 1, f)).toFixed(5)})`);
    set(block, 'opacity', mix(0.3, 1, f).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
