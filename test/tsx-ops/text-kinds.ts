// The text kinds of the TSX operation monkey's catalogue (test/tsx-ops/catalogue.ts): per-character animation (units,
// split and stagger, order, mask, origin, presets, removal) as the Studio's units header writes it, and words typed in
// place on a plain text, a Layer's node or a keyed text, as the frame's text editor writes them.
import assert from 'node:assert/strict';
import { sourceOf, valueOf, keyAt, type Stop } from '../../core/tsx-values.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { textAt, type TextAt } from '../../core/tsx-text.ts';
import {
  addUnitValue,
  isAnimatorAttr,
  isUnitValue,
  PRESETS,
  presetSets,
  removeAnimator,
  SPLITS,
  STAGGER_EASES,
  STAGGER_FROM,
  UNIT_VALUES,
} from '../../core/text-animator.ts';
import { elementOf, elements, pick, written, type Found, type Hit, type Kind, type Look, type Step } from './catalogue.ts';
const texts = (l: Look) => elements(l.tree).filter((e) => e.el.tag === 'Text' && !e.layer);
const animated = (l: Look) => texts(l).filter((e) => [...written(e)].some(isAnimatorAttr));
const withUnits = (l: Look) => texts(l).filter((e) => [...written(e)].some(isUnitValue));
/** A text put back when there is none, as a person adds one before animating it. */
const aText = (kind: string): Step => ({ kind, op: 'add_elements', input: { start: 0, items: [{ kind: 'text' }] } });

/** What the source of each set reads as now: equal values, whatever the printer did with spaces. */
function assertSets(after: Look, element: string, sets: { attr: string; value: string | null }[]) {
  const el = elements(after.tree).find((e) => elementOf(e) === element)?.el;
  assert.ok(el, `${element} is gone after its attributes were set`);
  const last = new Map(sets.map((s) => [s.attr, s.value]));
  for (const [attr, value] of last) {
    if (value === null) assert.equal(el.attrs[attr], undefined, `${element}.${attr} is still written`);
    else assert.deepEqual(valueOf(el.attrs[attr] ?? ''), valueOf(value), `${element}.${attr} reads back otherwise`);
  }
}
/** set_tsx_attrs on one text, checked as written. */
function textSets(kind: string, e: Found, sets: { attr: string; value: string | null }[], extra?: (h: Hit) => Promise<void>): Step {
  const element = elementOf(e);
  return {
    kind,
    op: 'set_tsx_attrs',
    where: 'path',
    input: { sets: sets.map((x) => ({ element, ...x })) },
    check: async (h) => {
      assertSets(h.after, element, sets);
      await extra?.(h);
    },
  };
}
/** The unit values element_params lists in the text's 逐字动画 group (#1779): what the Studio's rows show. */
async function unitRows(h: Hit, element: string): Promise<string[]> {
  const p = await h.run('element_params', { composition: 'film', element });
  return (p.params as { name: string; group?: string }[]).filter((x) => x.group === 'units').map((x) => x.name);
}

/** The words a text shows at local time t: keyframed text holds each stop's words. */
const wordsAt = (stops: readonly Stop[], t: number) => {
  let v = stops[0]?.value ?? '';
  for (const s of stops) if (s.at <= t + 1e-6) v = s.value;
  return String(v);
};
/** Every text a double click on the frame edits in place, as core/tsx-text.ts addresses it. */
function editable(tree: TsxTree): { target: string; at: TextAt }[] {
  return elements(tree)
    .filter((e) => e.el.tag === 'Text')
    .flatMap((e) => {
      const ids = e.layer ? [e.el.id, e.layer] : [e.el.id];
      const got = textAt(tree, ids, e.layer ?? e.el.id);
      return got && !('why' in got) ? [{ target: e.layer ?? e.el.id, at: got }] : [];
    });
}

/** What a person may type into a text on the frame. */
export const WORDS = ['', 'Hi', '让它动起来', 'a "quoted" word', 'braces {x} </Text>', 'two\nlines', "it's 100%", '🎬 emoji', 'C:\\new', 'R&amp;D & co'];
/** Pictures a person adds to a note: two 1 × 1 PNGs (red, blue). */

/** The 逐字动画 kinds (#1779), as the Studio writes them, and words typed where they are drawn (#1743). */
export const TEXT_KINDS: Kind[] = [
  // ------------------------------------------------------------------ the 逐字动画 group (#1779), as the Studio writes it
  {
    // a unit value added from +: its entrance, with a split and a stagger when the text has none
    name: 'animator:unit-add',
    group: '1779',
    ready: (l) => texts(l).length > 0,
    setup: () => aText('animator:unit-add/setup'),
    make: (r, l) => {
      const t = pick(r, texts(l));
      const u = pick(r, UNIT_VALUES);
      return textSets('animator:unit-add', t, addUnitValue(written(t), u.attr, +(r() * 2).toFixed(2)), async (h) => {
        assert.ok((await unitRows(h, elementOf(t))).includes(u.attr), `${u.attr} is not a row of the 逐字动画 group`);
      });
    },
  },
  {
    // one unit value taken away (its row's menu)
    name: 'animator:unit-remove',
    group: '1779',
    ready: (l) => withUnits(l).length > 0,
    setup: (r, l) => {
      const t = texts(l);
      if (!t.length) return aText('animator:unit-remove/setup');
      const e = pick(r, t);
      return { ...textSets('animator:unit-remove/setup', e, addUnitValue(written(e), pick(r, UNIT_VALUES).attr, 0)), check: undefined };
    },
    make: (r, l) => {
      const t = pick(r, withUnits(l));
      const attr = pick(r, [...written(t)].filter(isUnitValue));
      return textSets('animator:unit-remove', t, [{ attr, value: null }], async (h) => {
        assert.ok(!(await unitRows(h, elementOf(t))).includes(attr), `${attr} is still a row`);
      });
    },
  },
  {
    // the header's split choice and the stagger bar dragged
    name: 'animator:split-stagger',
    group: '1779',
    ready: (l) => texts(l).length > 0,
    setup: () => aText('animator:split-stagger/setup'),
    make: (r, l) =>
      textSets('animator:split-stagger', pick(r, texts(l)), [
        { attr: 'split', value: JSON.stringify(pick(r, SPLITS)) },
        { attr: 'stagger', value: `{${pick(r, [0, 0.02, 0.06, 0.3, -0.04])}}` },
      ]),
  },
  {
    // which unit goes first (taken away at its default, start), a shuffle's seed, and how the delays spread
    name: 'animator:order',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:order/setup', pick(r, texts(l)), [{ attr: 'split', value: '"chars"' }]), check: undefined }
        : aText('animator:order/setup'),
    make: (r, l) => {
      const t = pick(r, animated(l));
      const from = pick(r, STAGGER_FROM);
      const ease = pick(r, STAGGER_EASES);
      // a default is written by taking the attribute away, as the header's menu does; one not written stays so
      const has = written(t);
      return textSets('animator:order', t, [
        ...(from !== 'start' ? [{ attr: 'staggerFrom', value: JSON.stringify(from) }] : has.has('staggerFrom') ? [{ attr: 'staggerFrom', value: null }] : []),
        ...(from === 'random' ? [{ attr: 'staggerSeed', value: `{${1 + Math.floor(r() * 5)}}` }] : []),
        ...(ease !== 'linear'
          ? [{ attr: 'staggerEase', value: JSON.stringify(ease) }]
          : has.has('staggerEase')
            ? [{ attr: 'staggerEase', value: null }]
            : [{ attr: 'staggerEase', value: '"out"' }]),
      ]);
    },
  },
  {
    // the mask (遮罩): each unit lifts out of its own line
    name: 'animator:mask',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:mask/setup', pick(r, texts(l)), [{ attr: 'split', value: '"auto"' }]), check: undefined }
        : aText('animator:mask/setup'),
    make: (r, l) => {
      const t = pick(r, animated(l));
      return textSets('animator:mask', t, [{ attr: 'unitMask', value: t.el.attrs.unitMask ? null : '{true}' }]);
    },
  },
  {
    // a turn about a line through each unit (unitOriginY), set or taken away
    name: 'animator:origin',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:origin/setup', pick(r, texts(l)), [{ attr: 'split', value: '"words"' }]), check: undefined }
        : aText('animator:origin/setup'),
    make: (r, l) => textSets('animator:origin', pick(r, animated(l)), [{ attr: 'unitOriginY', value: pick(r, ['{0}', '{0.5}', '{1}', null]) }]),
  },
  {
    // a named animator from +: what was written is taken away but for what it writes again
    name: 'animator:preset',
    group: '1779',
    ready: (l) => texts(l).length > 0,
    setup: () => aText('animator:preset/setup'),
    make: (r, l) => {
      const t = pick(r, texts(l));
      const p = pick(r, PRESETS);
      const sets = presetSets(written(t), p.id, +(r() * 2).toFixed(2));
      return textSets('animator:preset', t, sets, async (h) => {
        const rows = await unitRows(h, elementOf(t));
        for (const k of p.keys) assert.ok(rows.includes(k.attr), `${p.id}: ${k.attr} is not a row`);
      });
    },
  },
  {
    // the animator taken away from the header's menu: nothing of it is left
    name: 'animator:remove',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:remove/setup', pick(r, texts(l)), [{ attr: 'split', value: '"auto"' }]), check: undefined }
        : aText('animator:remove/setup'),
    make: (r, l) => {
      const t = pick(r, animated(l));
      return textSets('animator:remove', t, removeAnimator(written(t)), (h) => {
        const el = elements(h.after.tree).find((e) => elementOf(e) === elementOf(t))!.el;
        assert.deepEqual(Object.keys(el.attrs).filter(isAnimatorAttr), [], 'some of the animator is left');
        return Promise.resolve();
      });
    },
  },
  // ------------------------------------------------------------------ words typed where they are drawn (#1743)
  {
    // a <Text>'s text, a layer's text node, keyframed words (the keyframe at the playhead), written as the preview's
    // field writes them; any words, quotes, braces and new lines among them
    name: 'text:typed',
    group: '1743',
    ready: (l) => editable(l.tree).length > 0,
    setup: () => aText('text:typed/setup'),
    make: (r, l) => {
      const { at } = pick(r, editable(l.tree));
      const words = pick(r, WORDS);
      const local = at.stops ? +(r() * 2).toFixed(2) : 0;
      const value = at.stops ? sourceOf({ kind: 'keys', stops: keyAt(at.stops, local, words), numeric: false }) : sourceOf({ kind: 'text', text: words });
      const step: Step = at.layer
        ? {
            kind: 'text:typed',
            op: 'write_tsx_nodes',
            where: 'path',
            typed: true,
            input: { layer: at.layer, edit: { edit: 'value', node: at.node, attr: at.attr, value } },
          }
        : { kind: 'text:typed', op: 'set_tsx_attr', where: 'path', typed: true, input: { element: at.node, attr: at.attr, value } };
      step.check = (h) => {
        const now = editable(h.after.tree).find((x) => x.at.node === at.node && x.at.layer === at.layer)?.at;
        assert.ok(now, `${at.node} cannot be edited in place after its words were typed`);
        assert.equal(now.stops ? wordsAt(now.stops, local) : now.text, words, `${at.node} shows other words`);
      };
      return step;
    },
  },
];
