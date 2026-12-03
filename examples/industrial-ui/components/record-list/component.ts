// <record-list>: a ledger of numbered records, the way a manual decorates itself with real numbers. A counter at the
// top right counts from `from` to `to`, then each record steps in on its own row (an ink number tag cut at one corner,
// a date, a name, a count), the current one's tag in the accent with a bar dropping in at its left; under them, a row of
// totals counting up. Rows are `No.024|2026.10.17|name|6,380 字`; totals `value|unit|LABEL`. Anchored at the top left.
import {
  baseCss,
  CJK,
  clamp,
  cut,
  decode,
  exitStyle,
  h,
  MECH,
  palette,
  rows,
  set,
  SNAP,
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
  from: number;
  to: number;
  digits: number;
  rows: string;
  current: number;
  totals: string;
  step: number;
  scale: number;
};

/** A number written as the text it stands in for (thousands separators, decimals) at progress k. */
function countTo(target: string, k: number): string {
  const m = /^([^\d]*)([\d,]*\.?\d+)(.*)$/.exec(target);
  if (!m) return target;
  const raw = m[2]!.replace(/,/g, '');
  const dec = raw.includes('.') ? raw.split('.')[1]!.length : 0;
  const v = Number(raw) * clamp(k);
  let s = v.toFixed(dec);
  if (m[2]!.includes(',')) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return m[1] + s + m[3];
}

export default class RecordList extends HTMLElement {
  private p?: { root: HTMLElement; head: HTMLElement; label: HTMLElement; counter: HTMLElement; rule: HTMLElement; list: HTMLElement; totals: HTMLElement };

  build() {
    const label = h('div', 'eyebrow');
    const counter = h('div', 'counter num');
    const head = h('div', 'head', label, counter);
    const rule = h('div', 'rule');
    const list = h('div', 'list');
    const totals = h('div', 'totals');
    const root = h('div', 'root', head, rule, list, totals);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('record-list') +
          `
        record-list .root { position: absolute; left: 0; top: 0; right: 0; }
        record-list .head { display: flex; justify-content: space-between; align-items: flex-end; }
        record-list .counter { font-weight: ${weightCss('heavy')}; line-height: 1; letter-spacing: 0.04em; }
        record-list .rule { transform-origin: 0 0; }
        record-list .row { display: grid; align-items: center; position: relative; }
        record-list .row .tag { font-weight: ${weightCss('bold')}; font-stretch: 112%; justify-self: start; position: relative; }
        record-list .row .date { font-variant-numeric: tabular-nums; font-stretch: 112%; font-weight: ${weightCss('medium')}; }
        record-list .row .name { font-family: ${CJK}; font-weight: ${weightCss('bold')}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        record-list .row .count { text-align: right; font-weight: ${weightCss('semibold')}; font-variant-numeric: tabular-nums; white-space: nowrap; }
        record-list .row .bar { position: absolute; left: 0; top: 12%; bottom: 12%; }
        record-list .row .line { position: absolute; left: 0; right: 0; bottom: 0; transform-origin: 0 0; }
        record-list .totals { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; }
        record-list .total .eyebrow { display: block; }
        record-list .total b { display: block; font-weight: ${weightCss('heavy')}; font-stretch: 112%; font-variant-numeric: tabular-nums; line-height: 1.1; }
        record-list .total span { font-family: ${CJK}; }
      `,
      ),
      root,
    );
    this.p = { root, head, label, counter, rule, list, totals };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const k = p.scale || 1;
    const px = (v: number) => `${(v * k).toFixed(2)}px`;
    const f = ctx.frame;
    set(q.root, 'color', c.ink);

    // the counter
    text(
      q.label,
      decode(
        p.label ?? '',
        step(t, 0, 0.36, (x) => x),
        f,
        3,
      ),
    );
    set(q.label, 'fontSize', font(ctx, 'label', k));
    set(q.label, 'color', c.ink2);
    const kc = step(t, 0.1, 1.4, SNAP);
    const val = Math.round((p.from ?? 0) + ((p.to ?? 0) - (p.from ?? 0)) * kc);
    text(q.counter, String(val).padStart(Math.round(p.digits ?? 6), '0'));
    set(q.counter, 'fontSize', font(ctx, 'lead', k));
    set(q.rule, 'height', px(2));
    set(q.rule, 'marginTop', px(14));
    set(q.rule, 'background', c.ink);
    set(q.rule, 'transform', `scaleX(${step(t, 0, 0.42, MECH).toFixed(4)})`);

    // the records
    const rs = rows(p.rows ?? '');
    if (q.list.childElementCount !== rs.length)
      q.list.replaceChildren(
        ...rs.map(() => h('div', 'row', h('i', 'bar'), h('div', 'tag'), h('div', 'date'), h('div', 'name'), h('div', 'count'), h('i', 'line'))),
      );
    const gap = p.step ?? 0.38;
    const cur = Math.round(p.current ?? 0);
    rs.forEach((r, i) => {
      const row = q.list.children[i] as HTMLElement;
      const [bar, tag, date, name, count, line] = [...row.children] as HTMLElement[];
      const at = 0.35 + i * gap;
      const kr = step(t, at, 0.32, SNAP);
      set(row, 'gridTemplateColumns', `${(130 * k).toFixed(1)}px ${(150 * k).toFixed(1)}px 1fr auto`);
      set(row, 'height', px(62));
      set(row, 'paddingLeft', px(14));
      set(row, 'opacity', clamp(kr * 1.5).toFixed(3));
      set(row, 'transform', `translateX(${((1 - kr) * -14 * k).toFixed(2)}px)`);
      const isCur = i === cur;
      text(tag!, r[0] ?? '');
      set(tag!, 'fontSize', font(ctx, 'micro', k));
      set(tag!, 'padding', `${px(4)} ${px(12)} ${px(4)} ${px(8)}`);
      set(tag!, 'background', isCur ? c.signal : c.tagBg);
      set(tag!, 'color', isCur ? c.onSignal : c.tagFg);
      set(tag!, 'clipPath', cut(96 * k, 26 * k, { br: 7 * k }));
      set(tag!, 'width', px(96));
      set(tag!, 'height', px(26));
      text(
        date!,
        decode(
          r[1] ?? '',
          step(t, at, 0.36, (x) => x),
          f,
          40 + i,
        ),
      );
      set(date!, 'fontSize', font(ctx, 'label', k));
      set(date!, 'color', c.ink2);
      text(name!, r[2] ?? '');
      set(name!, 'fontSize', font(ctx, 'caption', k));
      text(count!, r[3] ?? '');
      set(count!, 'fontSize', font(ctx, 'label', k));
      set(count!, 'color', c.ink2);
      set(bar!, 'width', px(4));
      set(bar!, 'background', c.trace);
      set(bar!, 'transform', `scaleY(${isCur ? step(t, at + 0.2, 0.3, MECH).toFixed(4) : 0})`);
      set(line!, 'height', '1px');
      set(line!, 'background', c.rule);
      set(line!, 'transform', `scaleX(${step(t, at, 0.42, MECH).toFixed(4)})`);
    });

    // totals
    const ts = rows(p.totals ?? '');
    if (q.totals.childElementCount !== ts.length) q.totals.replaceChildren(...ts.map(() => h('div', 'total', h('div', 'eyebrow'), h('b'), h('span'))));
    set(q.totals, 'marginTop', px(rs.length ? 34 : 18));
    set(q.totals, 'gap', px(24));
    const tAt = 0.45 + rs.length * gap;
    ts.forEach((r, i) => {
      const e = q.totals.children[i] as HTMLElement;
      const [lab, num, unit] = [...e.children] as HTMLElement[];
      const kk = step(t, tAt + i * 0.1, 0.6, SNAP);
      set(e, 'opacity', clamp(kk * 2).toFixed(3));
      text(lab!, r[2] ?? '');
      set(lab!, 'fontSize', font(ctx, 'micro', k));
      set(lab!, 'color', c.ink2);
      text(num!, countTo(r[0] ?? '', kk));
      set(num!, 'fontSize', font(ctx, 'lead', k));
      set(num!, 'marginTop', px(6));
      text(unit!, r[1] ?? '');
      set(unit!, 'fontSize', font(ctx, 'label', k));
      set(unit!, 'color', c.ink2);
    });
    exitStyle(q.root, t, ctx, p.exit);
  }
}
