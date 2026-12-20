// A text's 逐字动画 group header (docs/decisions/text-animators.md §2, §3), the same on the timeline panel and under
// the text's row in a TSX composition's tab: the animator's settings, none keyframed. How the text splits (split), how
// far apart its units start (stagger), whether each shows only inside its line (unitMask), and + to add a unit value with
// an entrance at the playhead (and a split and stagger when the text has none), or a named animator in place of the
// text's own. Its name right-clicked takes the
// animator away. Each place reads the text its own way and writes through its own path (the timeline: set_tsx_attrs,
// which agents have too; the tab: its file's edit queue). The rows under it are ordinary value rows; the timeline's
// lane under the header is timeline-units.tsx.
import { untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { ElementParams } from '../../core/params.ts';
import {
  addUnitValue,
  PRESETS,
  presetSets,
  isUnitValue,
  removeAnimator,
  SPLITS,
  STAGGER_EASES,
  STAGGER_FROM,
  UNIT_VALUES,
  unitCount,
  unitDelays,
} from '../../core/text-animator.ts';
import { isTsxPath } from '../../core/tsx-tree.ts';
import { TO_OUTLINE, TO_UNITS, type TextConversion } from '../../core/text-convert.ts';
import { editOrigin } from './tsx-open';
import { op } from '../api';
import { here, scoped } from '../scope';
import { playhead, refresh, tell } from '../store';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { MiddleText } from '../ui/middle-text';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { NumberField } from '../ui/scrub';
import { Picker } from '../ui/select';
import { heldField } from './held-timing';
import { errorWords } from './error-words';

/** The engine's stagger when a split text writes none (format.rs: one frame at 30 fps). */
const STAGGER_DEFAULT = 1 / 30;

/** A stagger being dragged on a cascade bar or in a header's field, by element, until it is written. */
export const staggerDraft = scoped<Record<string, number>>({});

/** What a header shows and changes of a text's animator: the attributes the text writes, how it splits (null: it does
 * not), the stagger (a dragged one first), which unit goes first and its shuffle, how the delays spread, whether units
 * are masked, and when the text starts in its composition. */
export type Animator = {
  written: ReadonlySet<string>;
  split: string | null;
  stagger: number;
  from: string;
  seed: number;
  ease: string;
  mask: boolean;
  start: number;
};

/** A text's animator from its settings as read, each as written (a string, a number, true), or undefined. */
export function animatorOf(element: string, written: ReadonlySet<string>, read: (attr: string) => unknown, start: number): Animator {
  const stagger = Number(read('stagger'));
  const text = (attr: string, d: string) => (typeof read(attr) === 'string' ? (read(attr) as string) : d);
  return {
    written,
    split: typeof read('split') === 'string' ? (read('split') as string) : null,
    stagger: staggerDraft()[element] ?? (written.has('stagger') && Number.isFinite(stagger) ? stagger : STAGGER_DEFAULT),
    from: text('staggerFrom', 'start'),
    seed: Number(read('staggerSeed')) || 0,
    ease: text('staggerEase', 'linear'),
    mask: read('unitMask') === true,
    start,
  };
}

/** A text's animator as element_params read it, with its unit values' keyframe moments, how many units and when each
 * starts after the first. */
export function animatorFrom(p: ElementParams | null | undefined) {
  if (!p) return null;
  const by = new Map(p.params.map((x) => [x.name, x]));
  const a = animatorOf(p.element, new Set(by.keys()), (attr) => by.get(attr)?.value, p.start);
  const times = p.params.filter((x) => isUnitValue(x.name)).flatMap((x) => (x.stops ?? []).map((s) => s.t));
  const units = a.split ? unitCount(String(by.get('text')?.value ?? ''), a.split) : null;
  return { ...a, p, times, units, delays: unitDelays(units ?? 1, a.stagger, a.from, a.seed, a.ease) };
}

/** Attribute writes on one text: `value` its source, null to take it away. */
export type UnitsWrite = (sets: { attr: string; value: string | null }[]) => Promise<unknown>;

/** Writes attributes on `element` of `composition` (a composition's name or its .tsx path), then reads the file again. */
export function unitsWriter(element: string, composition: () => string, w = here()): UnitsWrite {
  return (sets) => {
    const c = untracked(composition);
    const path = isTsxPath(c) ? c : `compositions/${c}.tsx`;
    const ifOrigin = editOrigin(path, w);
    if (!ifOrigin) return Promise.resolve(false);
    return op('set_tsx_attrs', { path, ifOrigin, sets: sets.map((s) => ({ element, ...s })) }, w).then(
      async () => {
        await w.run(refresh);
        return true;
      },
      (e: unknown) => {
        w.run(() => tell(errorWords(e)));
        return false;
      },
    );
  };
}

/** A text turned into nodes (convert_text): a <Units> over it, or an <Outline> around it. */
export type UnitsConvert = (to: TextConversion) => Promise<unknown>;

/** Converts `element` of `composition`, then reads the file again; a refusal says why. */
export function unitsConverter(element: string, composition: () => string, w = here()): UnitsConvert {
  return (to) => {
    const c = untracked(composition);
    const path = isTsxPath(c) ? c : `compositions/${c}.tsx`;
    const ifOrigin = editOrigin(path, w);
    if (!ifOrigin) return Promise.resolve(false);
    return op('convert_text', { path, ifOrigin, element, to }, w).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(String((e as Error)?.message ?? e))),
    );
  };
}

/** The stagger dragged for `element` let go of. */
export const draftDone = (element: string) => {
  const d = { ...staggerDraft() };
  delete d[element];
  staggerDraft.set(d);
};

/** A number of seconds as a TSX attribute's source. */
export function staggerField(id: string, read: () => Animator | null, write: UnitsWrite) {
  return heldField<number>(
    'stagger:' + id,
    () => read()?.stagger ?? STAGGER_DEFAULT,
    (n) => (n === null ? draftDone(id) : staggerDraft.set({ ...staggerDraft(), [id]: n })),
    (n) => ({ [id]: { stagger: Math.round(n * 1000) / 1000 } }),
    async (n) => (await write([{ attr: 'stagger', value: secondsSource(n) }])) !== false,
  );
}

export const secondsSource = (n: number) => `{${Math.round(n * 1000) / 1000}}`;

/** The group's header: its name, then (once the text splits) how, the stagger and the mask, and +. `scope`: its test
 * ids' start (timeline, tsx), so both places can show at once. */
export function UnitsHeader(props: {
  id: string;
  animator: () => Animator | null;
  write: UnitsWrite;
  convert: UnitsConvert;
  locked?: () => boolean;
  height: number;
  indent: number;
  scope: string;
}) {
  const a = props.animator;
  const id = props.id;
  const write = props.write;
  const field = staggerField(id, a, write);
  const locked = () => !!props.locked?.();
  const opener = menuOpener();
  const test = (what: string) => `${props.scope}-units-${what}-${id}`;
  const add = (): MenuEntries =>
    UNIT_VALUES.filter((u) => !a()?.written.has(u.attr)).map((u) => ({
      label: tr(`timeline.unit_${u.attr}`),
      icon: 'diamond-plus',
      onSelect: () => {
        const now = a();
        if (now) void write(addUnitValue(now.written, u.attr, untracked(playhead) - now.start));
      },
      testID: `${test('add')}-${u.attr}`,
    }));
  // a named animator replaces the text's own, at the playhead (docs/decisions/text-animators.md §6)
  const presets = (): MenuEntries => [
    { type: 'separator' as const },
    ...PRESETS.map((p) => ({
      label: tr(`timeline.units_preset_${p.id}`),
      icon: 'wand-sparkles' as const,
      onSelect: () => {
        const now = a();
        if (now) void write(presetSets(now.written, p.id, untracked(playhead) - now.start));
      },
      testID: `${test('preset')}-${p.id}`,
    })),
  ];
  const orderOpener = menuOpener();
  // which unit goes first and how the delays spread: each a written attribute, taken away at its default
  const order = (): MenuEntries => {
    const now = a();
    if (!now) return [];
    const set = (attr: string, v: string, d: string) => void write([{ attr, value: v === d ? null : JSON.stringify(v) }]);
    return [
      ...STAGGER_FROM.map((f) => ({
        label: tr(`timeline.units_from_${f}`),
        icon: 'arrow-right-left' as const,
        checked: now.from === f,
        onSelect: () => set('staggerFrom', f, 'start'),
        testID: `${test('from')}-${f}`,
      })),
      now.from === 'random' && {
        label: tr('timeline.units_reshuffle'),
        icon: 'shuffle' as const,
        onSelect: () => void write([{ attr: 'staggerSeed', value: `{${now.seed + 1}}` }]),
        testID: test('reshuffle'),
      },
      { type: 'separator' as const },
      ...STAGGER_EASES.map((e) => ({
        label: tr(`timeline.units_ease_${e}`),
        icon: 'chart-spline' as const,
        checked: now.ease === e,
        onSelect: () => set('staggerEase', e, 'linear'),
        testID: `${test('ease')}-${e}`,
      })),
    ];
  };
  // the text as nodes: each unit drawn by a node of its own, or its glyphs one path (docs/decisions/text-animators.md §6)
  const menu = (): MenuEntries =>
    a()?.split
      ? [
          {
            label: tr('timeline.units_to_nodes'),
            icon: 'workflow',
            disabled: locked(),
            onSelect: () => void props.convert(TO_UNITS),
            testID: `menu-${test('to-nodes')}`,
          },
          {
            label: tr('timeline.units_to_outline'),
            icon: 'spline',
            disabled: locked(),
            onSelect: () => void props.convert(TO_OUTLINE),
            testID: `menu-${test('to-outline')}`,
          },
          { type: 'separator' as const },
          {
            label: tr('timeline.units_remove'),
            icon: 'trash',
            disabled: locked(),
            onSelect: () => void write(removeAnimator(a()!.written)),
            testID: `menu-${test('remove')}`,
          },
        ]
      : [];
  return (
    <View class="flex-row items-center gap-(--space-1)" style={{ height: props.height, paddingLeft: props.indent }} testID={test('head')}>
      {/* its name right-clicked turns the text into nodes or takes the animator away; menus are not nested, so + keeps its own */}
      <RightMenu class="min-w-0 flex-1" items={menu} testID={test('name')}>
        <View class="flex-row items-center gap-(--space-1)">
          <Icon name="type" size={14} tone="muted-foreground" />
          <View class="min-w-0 flex-1">
            <MiddleText text={tr('timeline.units')} class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground" />
          </View>
        </View>
      </RightMenu>
      <If when={a()?.split}>
        {(split) => (
          <>
            <Picker
              items={SPLITS.map((s) => ({ value: s, title: tr(`timeline.split_${s}`), short: tr(`timeline.split_${s}_short`) }))}
              value={split()}
              onChange={(v) => v !== split() && void write([{ attr: 'split', value: JSON.stringify(v) }])}
              label={tr('timeline.units_split')}
              size="sm"
              testID={test('split')}
            />
            <NumberField
              value={a()!.stagger}
              min={0}
              max={2}
              step={0.01}
              onChange={field.move}
              onEnd={field.end}
              label={tr('timeline.units_stagger')}
              testID={test('stagger')}
            />
            <RightMenu class="" items={order} opener={orderOpener}>
              <IconButton
                icon={a()!.from === 'random' ? 'shuffle' : 'arrow-right-left'}
                label={tr('timeline.units_order')}
                size="sm"
                selected={a()!.from !== 'start' || a()!.ease !== 'linear'}
                disabled={locked()}
                onPress={orderOpener.hold}
                testID={test('order')}
              />
            </RightMenu>
            <IconButton
              icon="square-dashed"
              label={tr('timeline.units_mask')}
              size="sm"
              selected={a()!.mask}
              disabled={locked()}
              onPress={() => void write([{ attr: 'unitMask', value: a()!.mask ? null : '{true}' }])}
              testID={test('mask')}
            />
          </>
        )}
      </If>
      <RightMenu class="" items={() => [...add(), ...presets()]} opener={opener}>
        <IconButton icon="plus" label={tr('timeline.units_add')} size="sm" disabled={locked()} onPress={opener.hold} testID={test('add')} />
      </RightMenu>
    </View>
  );
}
