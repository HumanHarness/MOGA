// <km-type>: a line that types itself after a blinking caret, as the launch films of AI products open. It can wrap
// itself in a prompt box (a + on the left, a send button on the right) and press send, and part of it can carry the
// purple gradient of kumomado.com. Lay it over a box as wide as the line may grow; it stays centred in it.
import { BASE, C, GRAD, caretOn, clamp, h, mix, ramp, set, spring, text, typedCount, type Ctx } from './km.ts';

type Props = {
  text: string;
  accent: string;
  size: number;
  weight: number;
  at: number;
  cps: number;
  caret: boolean;
  caretFrom: number;
  caretTo: number;
  align: string;
  pill: boolean;
  pillAt: number;
  sendAt: number;
  color: string;
};

export default class KmType extends HTMLElement {
  private p?: {
    wrap: HTMLElement;
    pill: HTMLElement;
    plus: HTMLElement;
    line: HTMLElement;
    a: HTMLElement;
    b: HTMLElement;
    c: HTMLElement;
    fresh: HTMLElement;
    caret: HTMLElement;
    send: HTMLElement;
    halo: HTMLElement;
  };

  build() {
    const a = h('span'),
      b = h('span', 'grad'),
      c = h('span'),
      fresh = h('span', 'fresh');
    const caret = h('span', 'caret');
    const line = h('span', 'line', a, b, c, fresh, caret);
    const plus = h('span', 'plus', '+');
    const halo = h('span', 'halo');
    const send = h('span', 'send', halo);
    send.insertAdjacentHTML(
      'beforeend',
      '<svg viewBox="0 0 24 24"><path d="M12 19V6M6 11l6-6 6 6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    );
    const pill = h('div', 'pill', plus, line, send);
    const wrap = h('div', 'wrap', pill);
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-type') +
          `
        km-type .wrap { position: absolute; inset: 0; display: flex; align-items: center; }
        km-type .pill { position: relative; display: flex; align-items: center; border-radius: 999px; white-space: nowrap; }
        km-type .line { position: relative; white-space: pre; }
        km-type .grad { background: ${GRAD}; -webkit-background-clip: text; background-clip: text; color: transparent; }
        km-type .caret { display: inline-block; vertical-align: -0.14em; width: 0.075em; height: 1.08em; margin-left: 0.05em; border-radius: 0.04em; background: ${C.purple2}; }
        km-type .plus { display: inline-flex; align-items: center; justify-content: center; overflow: hidden; color: ${C.mute}; font-weight: 400; flex: none; }
        km-type .send { position: relative; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: ${C.purple}; flex: none; overflow: visible; }
        km-type .send svg { width: 55%; height: 55%; position: relative; }
        km-type .halo { position: absolute; inset: 0; border-radius: 50%; background: ${C.purple2}; }
      `,
      ),
      wrap,
    );
    this.p = { wrap, pill, plus, line, a, b, c, fresh, caret, send, halo };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const px = p.size;
    set(P.wrap, 'justify-content', p.align === 'left' ? 'flex-start' : 'center');
    set(P.line, 'font-size', `${px}px`);
    set(P.line, 'font-weight', p.weight);
    set(P.line, 'color', p.color || C.ink);

    // typing: the newest character fades in over a few frames, as the reference's do
    const chars = [...(p.text ?? '')];
    const n = typedCount(t, p.at, p.cps, chars.length);
    const each = 1 / Math.max(1, p.cps);
    const fade = n > 0 && n < chars.length + 1 ? clamp((t - p.at - (n - 1) * each) / Math.min(each, 0.07)) : 1;
    const shown = chars.slice(0, Math.max(0, n - 1)).join('');
    const newest = n > 0 ? chars[n - 1] : '';
    // split what is typed around the accent (the gradient words)
    const full = chars.join('');
    const ai = p.accent ? full.indexOf(p.accent) : -1;
    const segs = (s: string) => {
      if (ai < 0) return [s, '', ''];
      return [s.slice(0, ai), s.slice(ai, ai + p.accent.length), s.slice(ai + p.accent.length)];
    };
    const [sa, sb, sc] = segs(shown + (fade >= 1 ? newest : ''));
    text(P.a, sa);
    text(P.b, sb);
    text(P.c, sc);
    text(P.fresh, fade < 1 ? newest : '');
    set(P.fresh, 'opacity', fade.toFixed(3));
    set(P.fresh, 'color', ai >= 0 && n - 1 >= ai && n - 1 < ai + p.accent.length ? C.purple3 : 'inherit');
    const typedTo = p.at + chars.length * each;
    const on = p.caret && t >= p.caretFrom && t < p.caretTo && caretOn(t, p.at, typedTo);
    set(P.caret, 'opacity', on ? 1 : 0);

    // the prompt box grows around the line
    const g = p.pill ? clamp(spring(t - p.pillAt, 0.7, 0.12), 0, 1.05) : 0;
    const k = clamp(g);
    const icon = px * 1.55;
    set(P.pill, 'padding', `${(px * 0.55 * k).toFixed(1)}px ${(px * 0.6 * k).toFixed(1)}px`);
    set(P.pill, 'gap', `${(px * 0.5 * k).toFixed(1)}px`);
    set(P.pill, 'background', `rgba(28,28,34,${(0.92 * k).toFixed(3)})`);
    set(
      P.pill,
      'box-shadow',
      k > 0 ? `0 0 0 1px rgba(255,255,255,${(0.09 * k).toFixed(3)}), 0 ${20 * k}px ${60 * k}px -20px rgba(109,71,254,${(0.55 * k).toFixed(3)})` : 'none',
    );
    set(P.plus, 'width', `${(icon * 0.7 * k).toFixed(1)}px`);
    set(P.plus, 'font-size', `${(px * 1.15).toFixed(1)}px`);
    set(P.plus, 'opacity', k.toFixed(3));
    const press = p.sendAt >= 0 && t >= p.sendAt ? Math.max(0, 1 - Math.abs(t - p.sendAt - 0.08) / 0.1) : 0;
    set(P.send, 'width', `${(icon * k).toFixed(1)}px`);
    set(P.send, 'height', `${(icon * k).toFixed(1)}px`);
    set(P.send, 'opacity', k.toFixed(3));
    set(P.send, 'transform', `scale(${(1 - press * 0.12).toFixed(3)})`);
    const hk = p.sendAt >= 0 ? clamp((t - p.sendAt) / 0.6) : 0;
    set(P.halo, 'opacity', hk > 0 && hk < 1 ? (0.5 * (1 - hk)).toFixed(3) : '0');
    set(P.halo, 'transform', `scale(${mix(1, 2.2, ramp(t, p.sendAt, 0.6)).toFixed(3)})`);
  }
}
