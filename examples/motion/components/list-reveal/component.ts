// <list-reveal>: a list that builds one point at a time. The heading rises in, then each item's marker pops on the
// fast spring and its line rises a beat later, the next item only once the eye has read the last (its reading time,
// 0.5–1.2 s, unless pace says otherwise). Keyframe `active` to walk through the items as a voice talks about each:
// the one spoken of keeps full strength on a tonal pill, the others step back.
import { ARRIVE, FADE, LEAVE, POP, REVEAL, baseCss, clamp, h, leaveAt, maskedLine, mix, readTime, scaleOf, set, type Ctx } from './motion.ts';

type Props = {
  items: string[];
  title: string;
  marker: 'dot' | 'number' | 'check';
  start: number;
  pace: number;
  hold: number;
  exit: boolean;
  active: number;
  focus: number;
};

type Row = { row: HTMLElement; mark: HTMLElement; text: HTMLElement };

export default class ListReveal extends HTMLElement {
  private p?: { block: HTMLElement; head: HTMLElement; headUnits: HTMLElement[]; pill: HTMLElement; rows: Row[]; list: HTMLElement };
  private shown = '';

  build(p: Props) {
    const { line: head, units: headUnits } = maskedLine('head', p.title);
    const pill = h('div', 'pill');
    const rows = p.items.map((item, i): Row => {
      const glyph = p.marker === 'number' ? String(i + 1) : p.marker === 'check' ? '✓' : '';
      const mark = h('div', `mark ${p.marker}`, glyph);
      const text = h('div', 'text', item);
      return { row: h('div', 'row', mark, text), mark, text };
    });
    const list = h('div', 'list', pill, ...rows.map((r) => r.row));
    const block = h('div', 'block', ...(p.title ? [head] : []), list);
    const dense = p.items.length > 4;
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('list-reveal') +
          `
        list-reveal .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; }
        list-reveal .head { font-size: 72em; font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; margin-bottom: 0.7em; align-self: center; text-align: center; max-width: 80%; }
        list-reveal .list { position: relative; display: flex; flex-direction: column; gap: ${dense ? 14 : 22}em; max-width: 76%; }
        list-reveal .row { position: relative; display: flex; align-items: center; gap: 32em; padding: 14em 40em 14em 24em; }
        list-reveal .pill { position: absolute; left: 0; right: 0; top: 0; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-secondary-container); }
        list-reveal .mark { flex: none; display: grid; place-items: center; font-weight: 700; }
        list-reveal .mark.dot { width: 22em; height: 22em; margin: 0 13em; border-radius: 50%; background: var(--md-sys-color-primary); }
        list-reveal .mark.number, list-reveal .mark.check { border-radius: 50%; font-size: 32em; width: 2em; height: 2em;
          background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
        list-reveal .text { font-size: ${dense ? 44 : 52}em; font-weight: 600; line-height: 1.2; text-wrap: balance; }
      `,
      ),
      block,
    );
    this.p = { block, head, headUnits, pill, rows, list };
    this.shown = JSON.stringify([p.items, p.title, p.marker]);
  }

  /** When each row starts, from start: the heading takes half a second, then each row its reading time (or pace). */
  times(p: Props): number[] {
    let t = p.start + (p.title ? 0.5 : 0);
    return p.items.map((item) => {
      const at = t;
      t += p.pace > 0 ? p.pace : clamp(readTime(item) * 0.6, 0.5, 1.2);
      return at;
    });
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.items, p.title, p.marker])) this.build(p);
    const { block, headUnits, pill, rows } = this.p!;
    const k = scaleOf(ctx);
    set(this, 'fontSize', `${k}px`);

    const at = this.times(p);
    const landed = (at.at(-1) ?? p.start) + REVEAL.dur;
    // the hold: long enough to read the whole list again quickly, at least 2 s
    const out = leaveAt(ctx, landed, p.hold, Math.max(2, readTime(p.items.join(' ')) * 0.6), 0.45 + 0.04 * rows.length);
    const leaving = p.exit ? t - out : -1;

    // heading: rises out of its mask with the title stagger
    headUnits.forEach((u, i) => {
      const s = t - p.start - i * 0.05;
      const l = leaving > 0 ? ctx.ease(LEAVE, leaving - 0.04 * rows.length) : 0;
      set(u, 'transform', `translateY(${((1 - ctx.ease(REVEAL, s)) * 105 - l * 105).toFixed(2)}%)`);
      set(u, 'opacity', clamp(ctx.ease(FADE, s) - l).toFixed(3));
    });

    // active: which row the voice is on (-1: none). Rows away from it step back once anything is active, and the pill
    // slides under it on whatever ease the keyframes use
    const a = p.active;
    const engaged = clamp(a + 1);
    rows.forEach(({ row, mark, text }, i) => {
      const s = t - at[i];
      // marker pops on the fast spring; the line rises 0.45 em and sharpens from a soft blur a beat later
      const pop = ctx.ease(POP, s);
      const r = ctx.ease(ARRIVE, s - 0.07);
      const l = leaving > 0 ? ctx.ease(LEAVE, leaving - i * 0.04) : 0;
      const on = clamp(1 - Math.abs(a - i));
      const weight = 1 - engaged * (1 - on) * 0.55;
      set(mark, 'transform', `scale(${Math.max(0, pop * (1 + 0.12 * on * engaged) * (1 - l)).toFixed(4)})`);
      set(text, 'transform', `translateY(${((1 - r) * 0.45 - l * 0.3).toFixed(3)}em)`);
      set(text, 'filter', r < 0.98 ? `blur(${((1 - r) * 6 * k).toFixed(2)}px)` : '');
      set(row, 'opacity', (clamp(ctx.ease(FADE, s - 0.07)) * weight * (1 - l)).toFixed(3));
    });

    // the pill: under the active row, its height and position read from the laid-out rows (between two rows while
    // the keyframes move it)
    if (rows.length) {
      const i0 = clamp(Math.floor(a), 0, rows.length - 1);
      const i1 = clamp(i0 + 1, 0, rows.length - 1);
      const u = clamp(a - i0);
      const r0 = rows[i0]!.row,
        r1 = rows[i1]!.row;
      const y = mix(r0.offsetTop, r1.offsetTop, u);
      const hh = mix(r0.offsetHeight, r1.offsetHeight, u);
      // it fades in once the row it sits under has arrived, and widens to the row on the settle spring as it engages
      const here = at[clamp(Math.round(a), 0, rows.length - 1)] ?? 0;
      const shown = engaged * clamp(ctx.ease(FADE, t - here - 0.15)) * (leaving > 0 ? 1 - clamp(ctx.ease(LEAVE, leaving)) : 1);
      set(pill, 'top', `${y.toFixed(2)}px`);
      set(pill, 'height', `${hh.toFixed(2)}px`);
      set(pill, 'opacity', shown.toFixed(3));
      set(pill, 'transform', `scaleX(${mix(0.94, 1, engaged).toFixed(4)})`);
    }

    const f = clamp(p.focus);
    set(block, 'transform', `scale(${mix(0.94, 1, f).toFixed(4)})`);
    set(block, 'opacity', mix(0.3, 1, f).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
