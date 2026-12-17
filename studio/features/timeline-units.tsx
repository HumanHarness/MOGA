// A text's 逐字动画 group on the timeline panel (docs/decisions/text-animators.md §2): its header row and its lane.
// The header holds the animator's settings, none keyframed: how the text splits (split), how far apart its units start
// (stagger), whether each shows only inside its line (unitMask), and + to add a unit value with an entrance at the
// playhead (and a split and stagger when the text has none). Right-clicked, it takes the animator away. Its lane draws
// the cascade: from the earliest unit keyframe to when the last unit lands, a tick where each unit starts; the bar
// pressed picks every unit keyframe, its right end dragged sets the stagger, held while dragged and written once let go.
// Every write is set_tsx_attrs, which agents have too. The rows under it are ordinary key rows (unit-rows.ts).
import { Text, untracked, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { addUnitValue, cascade, isUnitValue, removeAnimator, SPLITS, staggerTo, UNIT_VALUES, unitCount } from '../../core/text-animator.ts';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { isTsxPath } from '../../core/tsx-tree.ts';
import { op } from '../api';
import { here, scoped } from '../scope';
import { playhead, refresh, tell, timelineComposition } from '../store';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { MiddleText } from '../ui/middle-text';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { NumberField } from '../ui/scrub';
import { Picker } from '../ui/select';
import { inContent } from '../ui/zoom';
import { keyId } from './key-pick';
import { keyPicked } from './held-picked';
import { INDENT, KEY_ROW } from './timeline-keys';
import { keyParams, rows } from './timeline-rows';
import { TREE_STEP } from './timeline-tree';

/** The engine's stagger when a split text writes none (format.rs: one frame at 30 fps). */
const STAGGER_DEFAULT = 1 / 30;
/** The most unit ticks drawn on a cascade bar; past it the bar alone says how long. */
const MAX_TICKS = 200;
/** The cascade bar's end handle (px). */
const HANDLE = 10;

/** A stagger being dragged on a cascade bar or in the header's field, by element, until it is written. */
export const staggerDraft = scoped<Record<string, number>>({});

/** A text's animator as its values were last read: its settings, its unit values' keyframe moments and how many units. */
function animatorOf(element: string) {
  const p = keyParams()[element];
  if (!p) return null;
  const by = new Map(p.params.map((x) => [x.name, x]));
  const split = typeof by.get('split')?.value === 'string' ? (by.get('split')!.value as string) : null;
  const written = Number(by.get('stagger')?.value);
  const stagger = staggerDraft()[element] ?? (Number.isFinite(written) && by.has('stagger') ? written : STAGGER_DEFAULT);
  const times = p.params.filter((x) => isUnitValue(x.name)).flatMap((x) => (x.stops ?? []).map((s) => s.t));
  const units = split ? unitCount(String(by.get('text')?.value ?? ''), split) : null;
  return { p, by, split, stagger, mask: by.get('unitMask')?.value === true, times, units };
}

function writer(row: TimelineRow, w = here()) {
  return (sets: { attr: string; value: string | null }[]) => {
    const c = untracked(timelineComposition) ?? '';
    const path = isTsxPath(c) ? c : `compositions/${c}.tsx`;
    return op('set_tsx_attrs', { path, sets: sets.map((s) => ({ element: row.id, ...s })) }, w).then(
      () => w.run(refresh),
      (e: unknown) => w.run(() => tell(String((e as Error)?.message ?? e))),
    );
  };
}

const done = (element: string) => {
  const d = { ...staggerDraft() };
  delete d[element];
  staggerDraft.set(d);
};

const seconds = (n: number) => `{${Math.round(n * 1000) / 1000}}`;

/** The group's header: its name, then (once the text splits) how, the stagger and the mask, and +. */
export function UnitsHeader(props: { row: TimelineRow & { depth?: number } }) {
  const w = here();
  const a = () => animatorOf(props.row.id);
  const write = writer(props.row, w);
  const locked = () => !!props.row.locked || !!props.row.layer?.locked;
  const opener = menuOpener();
  const id = props.row.id;
  const add = (): MenuEntries =>
    UNIT_VALUES.filter((u) => !a()?.by.has(u.attr)).map((u) => ({
      label: tr(`timeline.unit_${u.attr}`),
      icon: 'diamond-plus',
      onSelect: () => {
        const now = a();
        if (now) void write(addUnitValue(new Set(now.by.keys()), u.attr, untracked(playhead) - now.p.start));
      },
      testID: `timeline-units-add-${id}-${u.attr}`,
    }));
  const menu = (): MenuEntries =>
    a()?.split
      ? [
          {
            label: tr('timeline.units_remove'),
            icon: 'trash',
            disabled: locked(),
            onSelect: () => void write(removeAnimator(a()!.by.keys())),
            testID: `menu-timeline-units-remove-${id}`,
          },
        ]
      : [];
  return (
    <View
      class="flex-row items-center gap-(--space-1)"
      style={{ height: KEY_ROW, paddingLeft: INDENT + (props.row.depth ?? 0) * TREE_STEP }}
      testID={`timeline-units-head-${id}`}
    >
      {/* its name right-clicked takes the animator away; menus are not nested, so + keeps its own */}
      <RightMenu class="min-w-0 flex-1" items={menu} testID={`timeline-units-name-${id}`}>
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
              testID={`timeline-units-split-${id}`}
            />
            <NumberField
              value={a()!.stagger}
              min={0}
              max={2}
              step={0.01}
              onChange={(n) => staggerDraft.set({ ...staggerDraft(), [id]: n })}
              onEnd={(n) => void write([{ attr: 'stagger', value: seconds(n) }]).finally(() => w.run(() => done(id)))}
              label={tr('timeline.units_stagger')}
              testID={`timeline-units-stagger-${id}`}
            />
            <IconButton
              icon="square-dashed"
              label={tr('timeline.units_mask')}
              size="sm"
              selected={a()!.mask}
              disabled={locked()}
              onPress={() => void write([{ attr: 'unitMask', value: a()!.mask ? null : '{true}' }])}
              testID={`timeline-units-mask-${id}`}
            />
          </>
        )}
      </If>
      <RightMenu class="" items={add} opener={opener}>
        <IconButton
          icon="plus"
          label={tr('timeline.units_add')}
          size="sm"
          disabled={locked() || add().length === 0}
          onPress={opener.hold}
          testID={`timeline-units-add-${id}`}
        />
      </RightMenu>
    </View>
  );
}

/** The group's lane: the cascade bar, from the first unit keyframe to when the last unit lands. */
export function UnitsLane(props: { row: TimelineRow; x: (t: number) => number; per: () => number }) {
  const w = here();
  const write = writer(props.row, w);
  const id = props.row.id;
  const a = () => animatorOf(id);
  const span = () => {
    const now = a();
    return now?.split ? cascade(now.times, now.stagger, now.units ?? 1) : null;
  };
  const at = (t: number) => props.x((a()?.p.start ?? 0) + t);
  const locked = () => !!props.row.locked || !!props.row.layer?.locked;
  const said = () => tr('timeline.units_span', { count: a()?.units ?? '?', to: Math.round((span()?.to ?? 0) * 100) / 100 });
  // the bar pressed: every unit keyframe picked, as a value's name pressed picks its own
  const pickAll = () => {
    const now = a();
    if (!now) return;
    const fps = rows()?.fps ?? now.p.fps;
    const keys = now.p.params
      .filter((x) => isUnitValue(x.name))
      .flatMap((x) => (x.stops ?? []).map((s) => keyId({ element: id, name: x.name, frame: Math.round(s.t * fps) })));
    keyPicked.set(new Set(keys));
  };
  let x0 = 0;
  let to0 = 0;
  const grant = (e: GestureResponderEvent) => {
    x0 = inContent(e).pageX;
    to0 = span()?.to ?? 0;
  };
  const move = (e: GestureResponderEvent) => {
    const now = a();
    if (!now?.units || locked()) return;
    const to = to0 + (inContent(e).pageX - x0) * props.per();
    staggerDraft.set({ ...staggerDraft(), [id]: staggerTo(now.times, now.units, to) });
  };
  const release = () => {
    const d = staggerDraft()[id];
    if (d !== undefined) void write([{ attr: 'stagger', value: seconds(d) }]).finally(() => w.run(() => done(id)));
  };
  return (
    <View class="relative" style={{ height: KEY_ROW }} testID={`timeline-units-lane-${id}`}>
      <If when={span()}>
        {(s) => (
          <View
            class="absolute flex-row items-center overflow-hidden rounded-(--radius-xs) bg-primary/12"
            style={{ top: 7, height: KEY_ROW - 14, left: at(s().from), width: Math.max(4, at(s().to) - at(s().from)) }}
            onStartShouldSetResponder={() => true}
            onResponderRelease={pickAll}
            accessibilityLabel={said()}
            testID={`timeline-units-bar-${id}`}
          >
            {(s().starts.length <= MAX_TICKS ? s().starts : []).map((t) => (
              <View class="absolute top-0 bottom-0 w-px bg-primary/40" style={{ left: at(t) - at(s().from), pointerEvents: 'none' }} />
            ))}
            <Text
              class="px-(--space-2) text-(length:--type-label-small) leading-(--type-label-small-line) tabular-nums text-primary"
              style={{ pointerEvents: 'none' }}
            >
              {`${a()?.units ?? '?'} × ${(a()?.stagger ?? 0).toFixed(2)}s`}
            </Text>
            <If when={a()?.units && !locked()}>
              <View
                class="absolute top-0 bottom-0 rounded-(--radius-xs) bg-primary/50 hover:bg-primary"
                style={{ right: 0, width: HANDLE }}
                onStartShouldSetResponder={() => true}
                onResponderGrant={grant}
                onResponderMove={move}
                onResponderRelease={release}
                onResponderTerminate={() => done(id)}
                accessibilityLabel={said()}
                testID={`timeline-units-end-${id}`}
              />
            </If>
          </View>
        )}
      </If>
    </View>
  );
}
