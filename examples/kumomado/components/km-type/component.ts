// <km-type>: a line that types itself after a blinking caret, as the launch films of AI products open. It can wrap
// itself in a prompt box (a + on the left, a send button on the right) and press send, and part of it can carry the
// purple gradient of kumomado.com. Lay it over a box as wide as the line may grow; it stays centred in it.
import { BASE, C, GRAD, caretOn, clamp, h, mix, out, ramp, set, spring, type Ctx } from './km.ts';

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
  beat: number;
  mode: string;
};

export default class KmType extends HTMLElement {
  private p?: {
    wrap: HTMLElement;
    pill: HTMLElement;
    plus: HTMLElement;
    line: HTMLElement;
    words: HTMLElement;
    caret: HTMLElement;
    trail: HTMLElement;
    send: HTMLElement;
    halo: HTMLElement;
    spans: { e: HTMLElement; from: number; n: number; accent: boolean; i: number }[];
    key: string;
  };

  build() {
    const caret = h('span', 'caret');
    const trail = h('span', 'trail');
    const words = h('span', 'words');
    const line = h('span', 'line', trail, words, caret);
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
        km-type .line { position: relative; white-space: pre; display: block; height: 1.3em; line-height: 1.3em; overflow: visible; }
        km-type .words { position: absolute; left: 0; top: 0; white-space: pre; }
        km-type .w { display: inline-block; white-space: pre; will-change: transform, filter, opacity; }
        km-type .grad { background-image: ${GRAD}; background-repeat: no-repeat; -webkit-background-clip: text; background-clip: text; color: transparent; }
        km-type .caret { position: absolute; top: 0.11em; left: 0; width: 0.075em; height: 1.08em; border-radius: 0.04em; background: ${C.purple2}; }
        km-type .trail { position: absolute; top: 0.08em; height: 1.14em; left: 0; background: linear-gradient(90deg, rgba(109,71,254,0) 0%, rgba(109,71,254,0.12) 100%); border-radius: 0.08em; }
        km-type .plus { display: inline-flex; align-items: center; justify-content: center; overflow: hidden; color: ${C.mute}; font-weight: 400; flex: none; }
        km-type .send { position: relative; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: ${C.purple}; flex: none; overflow: visible; }
        km-type .send svg { width: 55%; height: 55%; position: relative; }
        km-type .halo { position: absolute; inset: 0; border-radius: 50%; background: ${C.purple2}; }
      `,
      ),
      wrap,
    );
    this.p = { wrap, pill, plus, line, words, caret, trail, send, halo, spans: [], key: '' };
  }

  renderAt(t: number, p: Props, _ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const px = p.size;
    set(P.wrap, 'justify-content', p.align === 'left' ? 'flex-start' : 'center');
    set(P.line, 'font-size', `${px}px`);
    set(P.line, 'font-weight', p.weight);
    set(P.line, 'color', p.color || C.ink);

    // the line arrives a word at a time, as the reference types: the caret runs ahead to where the word will end,
    // with a soft highlight trailing it, and the word itself comes up out of a blur and settles; the whole line
    // stays centred, sliding over smoothly as it grows
    const full = p.text ?? '';
    const key = full + '\u0000' + (p.accent ?? '');
    if (P.key !== key) {
      P.key = key;
      const ai = p.accent ? full.indexOf(p.accent) : -1;
      const parts = chunks(full, ai, ai < 0 ? -1 : ai + p.accent.length);
      P.spans = parts.map((c) => {
        const e = h('span', 'w' + (c.accent ? ' grad' : ''), c.text);
        return { e, from: c.from, n: [...c.text].length, accent: c.accent, i: 0 };
      });
      P.spans.forEach((s, i) => (s.i = i));
      P.words.replaceChildren(...P.spans.map((s) => s.e));
    }
    const each = 1 / Math.max(1, p.cps);
    const ENT = 0.34;
    let width = 0,
      caretX = 0,
      accL = -1,
      accR = 0;
    for (const s of P.spans) {
      const w = s.e.offsetWidth,
        l = s.e.offsetLeft;
      if (s.accent) {
        if (accL < 0) accL = l;
        accR = l + w;
      }
      const t0 = p.at + (p.beat > 0 ? s.i * p.beat : s.from * each);
      if (p.mode === 'rise') {
        // the calm way: the line is laid out whole from the start and each word just rises into its place and
        // fades up, on its beat; no blur, no caret, nothing slides
        const r = out(clamp((t - t0) / 0.5), 3);
        width += w;
        set(s.e, 'opacity', r.toFixed(3));
        set(s.e, 'filter', 'none');
        set(s.e, 'transform', r < 1 ? `translateY(${((1 - r) * 0.28).toFixed(3)}em)` : 'none');
        continue;
      }
      const k = clamp((t - t0) / ENT);
      const e3 = out(k, 3);
      width += p.pill ? w : w * out(clamp((t - t0) / 0.42), 3); // a prompt box keeps its size while the words type into it
      caretX += w * out(clamp((t - t0 + 0.02) / 0.12), 2);
      set(s.e, 'opacity', t < t0 ? 0 : mix(0.18, 1, out(k, 2)).toFixed(3));
      set(s.e, 'filter', k > 0 && k < 1 ? `blur(${((1 - e3) * px * 0.11).toFixed(2)}px)` : 'none');
      set(s.e, 'transform', k < 1 ? `translateY(${((1 - e3) * 0.16).toFixed(3)}em) scale(${mix(0.96, 1, e3).toFixed(4)})` : 'none');
    }
    for (const s of P.spans)
      if (s.accent) {
        set(s.e, 'background-size', `${Math.max(1, accR - accL)}px 100%`);
        set(s.e, 'background-position', `${accL - s.e.offsetLeft}px 0`);
      }
    // the trailing space of the last word is not part of the line
    set(P.line, 'width', `${Math.max(1, width - (p.mode === 'rise' || p.pill ? 0 : trailingSpace(P.spans, t, p.at, each, px, p.beat))).toFixed(1)}px`);
    const n = P.spans.length;
    const typedTo = n ? (p.beat > 0 ? p.at + (n - 1) * p.beat + 0.2 : p.at + (P.spans[n - 1].from + P.spans[n - 1].n) * each) : p.at;
    const on = p.caret && t >= p.caretFrom && t < p.caretTo && caretOn(t, p.at, typedTo);
    set(P.caret, 'opacity', on ? 1 : 0);
    set(P.caret, 'transform', `translateX(${caretX.toFixed(1)}px)`);
    const tr = p.caret && t >= p.at ? clamp(1 - (t - typedTo - 0.1) / 0.35) : 0;
    set(P.trail, 'opacity', tr.toFixed(3));
    set(P.trail, 'width', `${(px * 1.6).toFixed(0)}px`);
    set(P.trail, 'transform', `translateX(${(caretX - px * 1.6).toFixed(1)}px)`);

    // the prompt box grows around the line
    const g = p.pill ? clamp(spring(t - p.pillAt, 0.7, 0.12), 0, 1.05) : 0;
    const k = clamp(g);
    const icon = px * 1.55;
    set(P.pill, 'padding', `${(px * 0.55 * k).toFixed(1)}px ${(px * 0.6 * k).toFixed(1)}px`);
    set(P.pill, 'gap', `${(px * 0.5 * k).toFixed(1)}px`);
    set(P.pill, 'background', `rgba(255,255,255,${k.toFixed(3)})`);
    set(
      P.pill,
      'box-shadow',
      k > 0 ? `0 0 0 1.5px rgba(227,228,236,${k.toFixed(3)}), 0 ${16 * k}px ${40 * k}px -18px rgba(30,30,60,${(0.18 * k).toFixed(3)})` : 'none',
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

/** The line cut into the pieces it arrives in: a Latin word with the spaces after it, or two CJK characters with any
 * punctuation after them; a piece never straddles the edge of the accent. from: characters before it. */
function chunks(s: string, a0: number, a1: number): { text: string; from: number; accent: boolean }[] {
  const cs = [...s];
  const out: { text: string; from: number; accent: boolean }[] = [];
  const cjk = (c: string) => /[\u3000-\u9fff\uff00-\uffef]/.test(c);
  const punct = (c: string) => /[，。、！？：；,.!?:;）)」』…]/.test(c);
  // code-unit offsets of the accent, as characters
  const idx: number[] = [];
  let u = 0;
  for (const c of cs) {
    idx.push(u);
    u += c.length;
  }
  const inAcc = (i: number) => a0 >= 0 && idx[i] >= a0 && idx[i] < a1;
  let i = 0;
  while (i < cs.length) {
    const start = i;
    const acc = inAcc(i);
    if (cjk(cs[i]) && !punct(cs[i])) {
      let k = 0;
      while (i < cs.length && k < 2 && cjk(cs[i]) && !punct(cs[i]) && inAcc(i) === acc) {
        i++;
        k++;
      }
    } else {
      while (i < cs.length && !/\s/.test(cs[i]) && !(cjk(cs[i]) && !punct(cs[i])) && inAcc(i) === acc) i++;
    }
    while (i < cs.length && (punct(cs[i]) || /\s/.test(cs[i])) && inAcc(i) === acc) i++;
    if (i === start) i++;
    out.push({ text: cs.slice(start, i).join(''), from: start, accent: acc });
  }
  return out;
}

/** How much of the line's width is the spaces after its newest word (0 once a following word has come). */
function trailingSpace(spans: { e: HTMLElement; from: number; i: number }[], t: number, at: number, each: number, px: number, beat: number): number {
  let last: HTMLElement | null = null;
  for (const s of spans) if (t >= at + (beat > 0 ? s.i * beat : s.from * each)) last = s.e;
  if (!last) return 0;
  const m = /\s+$/.exec(last.textContent || '');
  return m ? m[0].length * px * 0.26 : 0;
}
