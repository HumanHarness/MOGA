// <terminal-card>: a command being typed and answered. A dark block (dark in both themes) with one corner cut, a small
// label, a prompt and the command typed at a person's pace with a solid caret, then the answer lines (a leading ✓ in the
// accent). With `quote`, a line in large bold type is typed under it afterwards, its caret in the accent: what you then
// tell your agent. Anchored at the top left; the block fills the box's width.
import {
  baseCss,
  CJK,
  clamp,
  cut,
  exitStyle,
  h,
  MECH,
  palette,
  rows,
  set,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
  weightCss,
} from './kit.ts';

type Props = Look & {
  label: string;
  prompt: string;
  command: string;
  output: string;
  typeAt: number;
  cps: number;
  quoteLabel: string;
  quote: string;
  scale: number;
};

export default class TerminalCard extends HTMLElement {
  private p?: {
    root: HTMLElement;
    block: HTMLElement;
    label: HTMLElement;
    line: HTMLElement;
    cmd: HTMLElement;
    caret: HTMLElement;
    out: HTMLElement;
    qlab: HTMLElement;
    quote: HTMLElement;
    qtext: HTMLElement;
    qcaret: HTMLElement;
  };

  build() {
    const label = h('div', 'eyebrow');
    const cmd = h('span');
    const caret = h('i', 'caret');
    const line = h('div', 'line', h('span', 'prompt'), cmd, caret);
    const out = h('div', 'out');
    const block = h('div', 'block', label, line, out);
    const qlab = h('div', 'eyebrow qlab');
    const qtext = h('span');
    const qcaret = h('i', 'caret');
    const quote = h('div', 'quote', qtext, qcaret);
    const root = h('div', 'root', block, qlab, quote);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('terminal-card') +
          `
        terminal-card .root { position: absolute; left: 0; top: 0; right: 0; }
        terminal-card .line, terminal-card .out { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace; white-space: pre; }
        terminal-card .caret { display: inline-block; vertical-align: -0.12em; }
        terminal-card .out div { white-space: pre; }
        terminal-card .quote { font-family: ${CJK}; font-weight: ${weightCss('black')}; white-space: nowrap; }
      `,
      ),
      root,
    );
    this.p = { root, block, label, line, cmd, caret, out, qlab, quote, qtext, qcaret };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const W = ctx.width || 1200;
    const bh = 170 * k;
    // the block opens like a shutter
    const ko = step(t, 0, 0.36, MECH);
    set(q.block, 'position', 'relative');
    set(q.block, 'background', c.bar);
    set(q.block, 'color', c.barText);
    set(q.block, 'padding', `${px(22)} ${px(30)}`);
    set(q.block, 'height', `${bh}px`);
    set(q.block, 'clipPath', ko < 1 ? `inset(0 ${((1 - ko) * 100).toFixed(2)}% 0 0)` : cut(W, bh, { tr: 26 * k }));
    text(q.label, p.label ?? '');
    set(q.label, 'fontSize', font(ctx, 'micro', k));
    set(q.label, 'opacity', '0.6');
    set(q.line, 'fontSize', font(ctx, 'body', k));
    set(q.line, 'marginTop', px(22));
    text(q.line.firstChild!.parentElement!.children[0]!, `${p.prompt ?? '$'} `);

    // typing: each character lands on its own frame, 10–25 a second
    const cps = clamp(p.cps ?? 16, 4, 40);
    const at = p.typeAt ?? 0.5;
    const cmd = [...String(p.command ?? '')];
    const typed = Math.max(0, Math.min(cmd.length, Math.floor((t - at) * cps)));
    text(q.cmd, cmd.slice(0, typed).join(''));
    const doneAt = at + cmd.length / cps;
    set(q.caret, 'width', px(14));
    set(q.caret, 'height', px(28));
    set(q.caret, 'background', c.barText);
    set(q.caret, 'opacity', t < doneAt + 0.3 ? '1' : '0');

    const outs = rows(p.output ?? '').map((r) => r.join(' | '));
    if (q.out.childElementCount !== outs.length) q.out.replaceChildren(...outs.map(() => h('div')));
    set(q.out, 'fontSize', font(ctx, 'caption', k));
    set(q.out, 'marginTop', px(12));
    outs.forEach((l, i) => {
      const e = q.out.children[i] as HTMLElement;
      const ok = l.startsWith('✓');
      e.innerHTML = '';
      if (ok) e.append(h('b', '', '✓'), l.slice(1));
      else e.append(l);
      const b = e.querySelector('b') as HTMLElement | null;
      if (b) set(b, 'color', c.signal);
      set(e, 'color', c.signal);
      set(e, 'opacity', t >= doneAt + 0.35 + i * 0.1 ? '1' : '0');
    });

    // the quote, typed after
    const qs = [...String(p.quote ?? '')];
    const qAt = doneAt + 1.1;
    set(q.qlab, 'display', qs.length ? 'block' : 'none');
    set(q.quote, 'display', qs.length ? 'block' : 'none');
    text(q.qlab, p.quoteLabel ?? '');
    set(q.qlab, 'fontSize', font(ctx, 'label', k));
    set(q.qlab, 'marginTop', px(46));
    set(q.qlab, 'color', c.ink2);
    set(q.qlab, 'opacity', step(t, qAt - 0.3, 0.3).toFixed(3));
    const qn = Math.max(0, Math.min(qs.length, Math.floor((t - qAt) * Math.min(cps, 12))));
    text(q.qtext, qs.slice(0, qn).join(''));
    set(q.quote, 'fontSize', font(ctx, 'title', k));
    set(q.quote, 'marginTop', px(10));
    set(q.quote, 'color', c.ink);
    set(q.qcaret, 'width', px(12));
    set(q.qcaret, 'height', px(62));
    set(q.qcaret, 'marginRight', px(10));
    set(q.qcaret, 'background', c.signal);
    set(q.qcaret, 'opacity', t >= qAt - 0.3 ? '1' : '0');
    q.quote.insertBefore(q.qcaret, q.qtext);
    exitStyle(q.root, t, ctx, p.exit);
  }
}
