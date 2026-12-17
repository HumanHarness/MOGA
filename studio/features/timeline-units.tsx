// A text's 逐字动画 group on the timeline panel (docs/decisions/text-animators.md §2): its header row (units-header.tsx,
// shared with the text's values in a composition's tab) and its lane. The lane draws the cascade: from the earliest unit
// keyframe to when the last unit lands, a tick where each unit starts; the bar pressed picks every unit keyframe, its
// right end dragged sets the stagger, held while dragged and written once let go. The rows under it are ordinary key
// rows (unit-rows.ts).
import { Text, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { cascade, isUnitValue, staggerTo } from '../../core/text-animator.ts';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { here } from '../scope';
import { timelineComposition } from '../store';
import { inContent } from '../ui/zoom';
import { keyId } from './key-pick';
import { keyPicked } from './held-picked';
import { INDENT, KEY_ROW } from './timeline-keys';
import { keyParams, rows } from './timeline-rows';
import { TREE_STEP } from './timeline-tree';
import { animatorFrom, draftDone, secondsSource, staggerDraft, unitsConverter, UnitsHeader, unitsWriter } from './units-header';

/** The most unit ticks drawn on a cascade bar; past it the bar alone says how long. */
const MAX_TICKS = 200;
/** The cascade bar's end handle (px). */
const HANDLE = 10;

/** The group's header on the timeline, indented as its layer's rows. */
export function TimelineUnitsHeader(props: { row: TimelineRow & { depth?: number } }) {
  return (
    <UnitsHeader
      id={props.row.id}
      animator={() => animatorFrom(keyParams()[props.row.id])}
      write={unitsWriter(props.row.id, () => timelineComposition() ?? '')}
      convert={unitsConverter(props.row.id, () => timelineComposition() ?? '')}
      locked={() => !!props.row.locked || !!props.row.layer?.locked}
      height={KEY_ROW}
      indent={INDENT + (props.row.depth ?? 0) * TREE_STEP}
      scope="timeline"
    />
  );
}

/** The group's lane: the cascade bar, from the first unit keyframe to when the last unit lands. */
export function UnitsLane(props: { row: TimelineRow; x: (t: number) => number; per: () => number }) {
  const w = here();
  const write = unitsWriter(props.row.id, () => timelineComposition() ?? '', w);
  const id = props.row.id;
  const a = () => animatorFrom(keyParams()[id]);
  const span = () => {
    const now = a();
    return now?.split ? cascade(now.times, now.delays) : null;
  };
  const at = (t: number) => props.x((a()?.start ?? 0) + t);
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
    staggerDraft.set({ ...staggerDraft(), [id]: staggerTo(now.times, now.units, to, now.from) });
  };
  const release = () => {
    const d = staggerDraft()[id];
    if (d !== undefined) void write([{ attr: 'stagger', value: secondsSource(d) }]).finally(() => w.run(() => draftDone(id)));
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
                onResponderTerminate={() => draftDone(id)}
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
