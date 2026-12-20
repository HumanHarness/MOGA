// A text's animator turned into nodes (docs/decisions/text-animators.md §6): 转为逐字节点 writes the text as a
// `<Units>` over it, its animator's moves as one unit child's keyframes each unit plays its own delay later, so a
// person can then give the units fonts, fills or turns of their own; 转为轮廓 wraps it in an `<Outline>`, its glyphs
// one path drawn in the text's colour. Both change only the tree: nothing on the frame moves. Pure: the convert_text
// operation (ops/registry/tsx.ts) reads the file and writes the tree this answers.
import { findElement, swapAt, type AttrWritten } from './tsx-attr.ts';
import { isAnimatorAttr, staggerSteps, unitCount, unitDelays, type UnitAttr } from './text-animator.ts';
import { canonValue, freeId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { sourceOf, valueOf } from './tsx-values.ts';

const refuse = (why: string): AttrWritten => ({ ok: false, why });

/** What a text is turned into: a `<Units>` over it, or an `<Outline>` around it. */
export type TextConversion = 'units' | 'outline';
export const TO_UNITS: TextConversion = 'units';
export const TO_OUTLINE: TextConversion = 'outline';

/** A unit value and the attribute of a unit child that draws the same move (unitY moves a unit down from its place). */
const AS_NODE: Partial<Record<UnitAttr, string>> = {
  unitY: 'y',
  unitOpacity: 'opacity',
  unitScale: 'scale',
  unitBlur: 'blur',
  unitRotateX: 'rotateX',
  unitWeight: 'weight',
};

/** What an animator does that no unit child has an attribute for: masking a unit by its line, turning it about a point
 * below its middle, scrambling it through glyphs. */
const NO_NODE: Record<string, string> = {
  unitMask: 'masks its units by their lines',
  unitOriginY: 'turns its units about a point below their middle',
  unitGlyph: 'scrambles its units through glyphs',
};

/** The text's attributes that place it in its composition and time (the engine's PLACE and its time).
 * When a Layer or Units draws the text, that container takes these attributes. */
export const TEXT_PLACEMENT = [
  'start',
  'duration',
  'x',
  'y',
  'anchorX',
  'anchorY',
  'position',
  'motionPath',
  'motionProgress',
  'threeD',
  'originZ',
  'rotate',
  'rotateX',
  'rotateY',
  'scale',
  'scaleX',
  'scaleY',
  'scaleZ',
  'opacity',
  'z',
  'fixed',
  'front',
  'when',
  'motionBlur',
  'motionBlurOff',
  'blur',
  'parent',
  'off',
  'solo',
  'muted',
  'locked',
  'label',
];

/** What an `<Outline>` takes from its text for its own: its time, how it shows and the timeline's switches. Its place
 * stays on the text, which the outline is drawn where. */
const OUTLINE_TAKES = [
  'start',
  'duration',
  'opacity',
  'blur',
  'z',
  'fixed',
  'front',
  'when',
  'motionBlur',
  'motionBlurOff',
  'off',
  'solo',
  'muted',
  'locked',
  'label',
];

/** A literal setting, or undefined when it is not written as one. */
function literal(el: TsxEl, attr: string): string | number | boolean | undefined {
  const src = el.attrs[attr];
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'text' ? v.text : v.kind === 'number' ? v.n : v.kind === 'switch' ? v.on : undefined;
}

const num = (v: number) => String(Math.round(v * 1e6) / 1e6);

/** The curve a named spread is, as an expression of `u` (0 to 1): the engine's in, out and inOut are cubic. */
const SPREAD: Record<string, (u: string) => string> = {
  in: (u) => `pow(${u}, 3)`,
  out: (u) => `(1 - pow(1 - ${u}, 3))`,
  inOut: (u) => `(${u} < 0.5 ? 4 * pow(${u}, 3) : 1 - pow(2 - 2 * ${u}, 3) / 2)`,
};

/** How long after the first unit unit `p.i` starts, as an expression of `p`: the animator's stagger, order and spread
 * (text-animator.ts unitDelays), worked out by each unit. A shuffle or a curve written as a token is the engine's own
 * and has no expression: each unit's delay is then written out, which needs the units counted (`count`). Null when it
 * cannot be. */
export function delaySource(stagger: number, from: string, ease: string, seed: number, count: number | null): string | null {
  const s = num(stagger);
  if (stagger === 0) return '0';
  if (from !== 'random' && (ease === 'linear' || ease in SPREAD)) {
    const out = 'floor(abs(2 * p.i - (p.n - 1)) / 2)';
    const rank = {
      start: 'p.i',
      end: '(p.n - 1 - p.i)',
      center: out,
      edges: `(floor((p.n - 1) / 2) - ${out})`,
    }[from];
    if (rank) {
      if (ease === 'linear') return rank === 'p.i' ? `p.i * ${s}` : `${rank} * ${s}`;
      const steps = from === 'center' || from === 'edges' ? 'max(floor((p.n - 1) / 2), 1)' : 'max(p.n - 1, 1)';
      return `${s} * ${steps} * ${SPREAD[ease]!(`${rank} / ${steps}`)}`;
    }
  }
  if (count === null) return null;
  const delays = unitDelays(count, stagger, from, seed, ease);
  if (staggerSteps(count, from) === 0) return '0';
  // each unit's own, the last one's for the rest
  return delays
    .slice(0, -1)
    .map((d, i) => `p.i === ${i} ? ${num(d)} : `)
    .join('')
    .concat(num(delays.at(-1)!));
}

/** Every id in the tree, for new ones made free of. */
const ids = (els: TsxEl[]): string[] => els.flatMap((e) => [e.id, ...ids(e.children)]);

/** The element as convert_text finds it: a `<Text>` written straight in a composition or group, not a layer's node. */
function textAt(tree: TsxTree, element: string) {
  const f = findElement(tree, element);
  if ('why' in f) return f;
  if (f.el.tag !== 'Text') return { why: `\`${element}\` is a <${f.el.tag}>, not a <Text>` };
  if (f.parent === 'Layer')
    return {
      why: `\`${element}\` is a node of layer \`${f.path.at(-2)}\`: a layer's nodes are changed with write_tsx_nodes`,
    };
  if (f.path.length < 2) return { why: `\`${element}\` is not inside a composition` };
  if (f.el.children.length)
    return {
      why: `\`${element}\` holds ${f.el.children.map((c) => `\`${c.id}\``).join(', ')}: take them out first`,
    };
  return f;
}

/** The tree with the element at `path` replaced by `wrapper`, in the same place among its siblings. */
const replaced = (tree: TsxTree, path: string[], wrapper: TsxEl): TsxTree => ({
  ...tree,
  root: swapAt(tree.root, path.slice(0, -1), (parent) => ({
    ...parent,
    children: parent.children.map((c) => (c.id === path.at(-1) ? wrapper : c)),
  })),
});

/** 转为逐字节点: text `element` as a `<Units>` drawing each unit with a `<Text>` of no words of its own, its animator's
 * unit values that child's values, each keyed one `{ keys, expr }` playing its keyframes the unit's delay later. The
 * text's place and time move onto the `<Units>` (which draws in its own place), its look stays on the text. Refused,
 * with why, for a text with no animator, an animator part no node has (a mask, a turn about the baseline, a scramble),
 * a unit value written as an expression, or delays that need the units counted where only the laid-out text knows them
 * (lines shuffled or on a custom curve). */
export function textToUnits(tree: TsxTree, element: string): AttrWritten & { units?: string; unit?: string } {
  const f = textAt(tree, element);
  if ('why' in f) return refuse(f.why);
  const el = f.el;
  const split = literal(el, 'split');
  if (typeof split !== 'string') return refuse(`\`${element}\` has no animator: give it a split first`);
  const kept = Object.keys(el.attrs).filter((a) => a in NO_NODE);
  if (kept.length)
    return refuse(
      `\`${element}\` ${kept.map((a) => NO_NODE[a]).join(' and ')} (${kept.join(', ')}), which no node does: take ${kept.length > 1 ? 'them' : 'it'} away first`,
    );
  const stagger = literal(el, 'stagger');
  const from = literal(el, 'staggerFrom') ?? 'start';
  const ease = literal(el, 'staggerEase') ?? 'linear';
  const seed = literal(el, 'staggerSeed') ?? 0;
  if ((el.attrs.stagger !== undefined && typeof stagger !== 'number') || typeof from !== 'string' || typeof ease !== 'string' || typeof seed !== 'number')
    return refuse(`\`${element}\`'s stagger is worked out by an expression: write it as a number first`);
  const text = literal(el, 'text');
  const count = typeof text === 'string' ? unitCount(text, split) : null;
  // the engine's stagger where a split text writes none: one frame at 30 fps
  const delay = delaySource(typeof stagger === 'number' ? stagger : 1 / 30, from, ease, seed, count);
  if (delay === null)
    return refuse(
      `\`${element}\` splits into lines ${from === 'random' ? 'shuffled' : `spread ${ease}`}: only the laid-out text knows how many, so no unit's delay can be written`,
    );
  const unitAttrs: Record<string, string> = {};
  for (const [attr, src] of Object.entries(el.attrs)) {
    const as = AS_NODE[attr as UnitAttr];
    if (!as) continue;
    const v = valueOf(src);
    if (v.kind === 'number') unitAttrs[as] = src;
    else if (v.kind === 'keys' && v.numeric) {
      const keys = sourceOf(v).slice(1, -1);
      unitAttrs[as] = canonValue(delay === '0' ? `{${keys}}` : `{{ keys: ${keys}, expr: (value, t, p) => valueAt(t - (${delay})) }}`);
    } else return refuse(`\`${element}\`.${attr} is worked out by an expression: a unit child cannot play it later by each unit's delay`);
  }
  const taken = new Set(ids(tree.root));
  const units = freeId(`${el.id}-units`, taken);
  taken.add(units);
  const unit = freeId(`${el.id}-unit`, taken);
  const own = Object.fromEntries(Object.entries(el.attrs).filter(([a]) => !isAnimatorAttr(a) && !TEXT_PLACEMENT.includes(a)));
  const wrapper: TsxEl = {
    id: units,
    tag: 'Units',
    ...(el.lead ? { lead: el.lead } : {}),
    attrs: {
      ...Object.fromEntries(TEXT_PLACEMENT.filter((a) => el.attrs[a] !== undefined).map((a) => [a, el.attrs[a]!])),
      split: el.attrs.split!,
    },
    children: [
      { id: el.id, tag: 'Text', attrs: own, children: [] },
      { id: unit, tag: 'Text', attrs: unitAttrs, children: [] },
    ],
  };
  return { ok: true, tree: replaced(tree, f.path, wrapper), units, unit };
}

/** 转为轮廓: text `element` wrapped in an `<Outline>`, its glyphs one path filled with the text's colour and stroked
 * with its stroke; the outline takes the text's time, opacity and switches, and the text keeps its place, which the
 * path is drawn at. An outline is one path, so the text's animator does not come with it: `dropped` names what was
 * taken away. */
export function textToOutline(tree: TsxTree, element: string): AttrWritten & { outline?: string; dropped?: string[] } {
  const f = textAt(tree, element);
  if ('why' in f) return refuse(f.why);
  const el = f.el;
  const outline = freeId(`${el.id}-outline`, new Set(ids(tree.root)));
  const dropped = Object.keys(el.attrs).filter(isAnimatorAttr);
  const moved = new Set([...OUTLINE_TAKES, 'color', 'stroke', 'strokeWidth', ...dropped]);
  const look: Record<string, string> = {
    // a <Text> with no colour is drawn black (format.rs own_text_item)
    fill: el.attrs.color ?? '"#000"',
    ...(el.attrs.stroke !== undefined ? { stroke: el.attrs.stroke } : {}),
    ...(el.attrs.strokeWidth !== undefined ? { strokeWidth: el.attrs.strokeWidth } : {}),
  };
  const wrapper: TsxEl = {
    id: outline,
    tag: 'Outline',
    ...(el.lead ? { lead: el.lead } : {}),
    attrs: {
      ...Object.fromEntries(OUTLINE_TAKES.filter((a) => el.attrs[a] !== undefined).map((a) => [a, el.attrs[a]!])),
      ...look,
    },
    children: [
      {
        id: el.id,
        tag: 'Text',
        attrs: Object.fromEntries(Object.entries(el.attrs).filter(([a]) => !moved.has(a))),
        children: [],
      },
    ],
  };
  return { ok: true, tree: replaced(tree, f.path, wrapper), outline, dropped };
}
