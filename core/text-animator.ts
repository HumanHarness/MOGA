// A text's animator (docs/decisions/text-animators.md): how it splits into units, how far apart they start, and the
// unit values keyframed as one unit moves, every other unit playing the same keyframes `stagger` later. The engine
// draws it (engine/format TEXT spec: split, stagger, unit*); this is the one catalogue the Studio's 逐字动画 group,
// its + menu and element_params read. Pure.

/** The unit values the group lists, by attribute. */
export type UnitAttr = 'unitY' | 'unitOpacity' | 'unitScale' | 'unitBlur' | 'unitRotateX' | 'unitWeight' | 'unitGlyph';

/** A unit value a person adds from +: where it enters from, and where it rests (the engine's value without it). */
export type UnitValue = {
  attr: UnitAttr;
  enter: number;
  rest: number;
  step: number;
  unit?: 'px' | '°';
};

/** The unit values, in the order the group lists them and + offers them. `unitGlyph` (a decode's scramble: it needs the
 * glyphs it draws from) and `unitWeight` (it rests at the text's own weight, which a variable face may not reach) are
 * listed when written but not offered. */
export const UNIT_VALUES: readonly UnitValue[] = [
  { attr: 'unitY', enter: 40, rest: 0, step: 1, unit: 'px' },
  { attr: 'unitOpacity', enter: 0, rest: 1, step: 0.01 },
  { attr: 'unitScale', enter: 0.6, rest: 1, step: 0.01 },
  { attr: 'unitBlur', enter: 12, rest: 0, step: 0.5, unit: 'px' },
  { attr: 'unitRotateX', enter: -90, rest: 0, step: 1, unit: '°' },
];

/** Written unit values the group lists but + does not offer. */
const LISTED_ONLY: readonly string[] = ['unitWeight', 'unitGlyph'] satisfies UnitAttr[];

/** The animator's settings, shown on the group's header rather than as rows: never keyframed. */
export const ANIMATOR_SETTINGS = ['split', 'stagger', 'unitMask', 'unitOriginY', 'glyphs'] as const;

/** How a text splits, as the header's choice offers it. `lines` is timed line by line. */
export const SPLITS = ['chars', 'words', 'auto', 'lines'] as const;
export type Split = (typeof SPLITS)[number];

/** The stagger a text gets when its first unit value is added (s). */
export const FIRST_STAGGER = 0.04;
/** How long an added unit value takes to enter (s), and its ease. */
export const ENTER_DUR = 0.4;
export const ENTER_EASE = 'out(3)';

/** Whether `attr` is a unit value (a row of the group). */
export const isUnitValue = (attr: string): attr is UnitAttr => UNIT_VALUES.some((u) => u.attr === attr) || LISTED_ONLY.includes(attr);
/** Whether `attr` belongs to the animator: a unit value or a setting. */
export const isAnimatorAttr = (attr: string) => isUnitValue(attr) || (ANIMATOR_SETTINGS as readonly string[]).includes(attr);

/** The group's order of a unit value (a written one + does not offer goes last). */
export const unitOrder = (attr: string) => {
  const i = UNIT_VALUES.findIndex((u) => u.attr === attr);
  return i < 0 ? UNIT_VALUES.length + LISTED_ONLY.indexOf(attr) : i;
};

const cjk = (c: string) => /[⺀-鿿가-힯豈-﫿＀-￯]/u.test(c);

/** How many units a text splits into, as the engine counts them (format.rs units): characters but spaces, words, or by
 * script (a CJK character or a word). Null for lines, which only the laid-out text knows. */
export function unitCount(text: string, split: string): number | null {
  if (split === 'lines') return null;
  if (split === 'words') return text.split(/\s+/u).filter(Boolean).length;
  if (split === 'auto') {
    let n = 0;
    let inWord = false;
    for (const c of text) {
      if (cjk(c)) {
        n++;
        inWord = false;
      } else if (/\s/u.test(c)) inWord = false;
      else if (!inWord) {
        n++;
        inWord = true;
      }
    }
    return n;
  }
  return [...text].filter((c) => !/\s/u.test(c)).length;
}

/** The stretch the animator plays over, on the element's clock: from its earliest unit keyframe to its latest one plus
 * `stagger` × (units − 1), when the last unit lands, and where each unit starts. Null without keyframes. */
export function cascade(times: readonly number[], stagger: number, units: number): { from: number; to: number; starts: number[] } | null {
  if (!times.length) return null;
  const first = Math.min(...times);
  const last = Math.max(...times);
  const n = Math.max(1, Math.floor(units));
  const starts = Array.from({ length: n }, (_, i) => first + i * stagger);
  return {
    from: Math.min(first, ...starts),
    to: Math.max(last, last + (n - 1) * stagger),
    starts,
  };
}

/** The stagger that makes the last unit land at `to` (s from the element's start), as the cascade bar's end dragged
 * there sets it; never below 0, on whole thousandths. */
export function staggerTo(times: readonly number[], units: number, to: number): number {
  if (!times.length || units < 2) return 0;
  const last = Math.max(...times);
  return Math.max(0, Math.round(((to - last) / (units - 1)) * 1000) / 1000);
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);

/** The TSX source of unit value `attr` entering at `at` (s from the element's start): from its entering value to where
 * it rests, over ENTER_DUR, out(3). */
export function entranceSource(attr: string, at: number): string {
  const u = UNIT_VALUES.find((x) => x.attr === attr);
  if (!u) throw new Error(`${attr} is not a unit value`);
  const t = Math.max(0, at);
  return `{[{ at: ${num(t)}, value: ${num(u.enter)} }, { at: ${num(t + ENTER_DUR)}, value: ${num(u.rest)}, ease: '${ENTER_EASE}' }]}`;
}

/** The attributes set_tsx_attrs writes to add unit value `attr` to a text at `at`: its entrance, and a split and a
 * stagger when the text has none. */
export function addUnitValue(written: ReadonlySet<string>, attr: string, at: number): { attr: string; value: string }[] {
  return [
    ...(written.has('split') ? [] : [{ attr: 'split', value: '"auto"' }]),
    ...(written.has('stagger') ? [] : [{ attr: 'stagger', value: `{${FIRST_STAGGER}}` }]),
    { attr, value: entranceSource(attr, at) },
  ];
}

/** The attributes set_tsx_attrs takes away to remove a text's animator: every one of it written. */
export const removeAnimator = (written: Iterable<string>) => [...written].filter(isAnimatorAttr).map((attr) => ({ attr, value: null }));
