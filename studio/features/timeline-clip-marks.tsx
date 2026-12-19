// A track's clip's keyframes, closed, on the timeline panel (timeline-panel.tsx): small diamonds along its foot, as its
// keyframe rows draw them (docs/decisions/timeline.md §7.4: keyframes belong to the clip and travel with it).
import { Text, View } from 'nsh';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { selection } from '../store';
import { Icon } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { moveDraft } from './held-timing';
import { keyIcon, keyRowOf } from './timeline-keys';
import { layerName } from './labels';
import { labelOfClip } from './timeline-looks';
import { ROW_GAP } from './timeline-folder';
import { keyedOf, opened } from './timeline-rows';
import { laneHeight } from './timeline-track-height';

export { LANE } from './timeline-track-height';

/** Its keyframes as small diamonds along a track's clip's foot (core/key-shape.ts keyMarks), moved with it while it is
 * dragged; those outside its window (a trimmed clip's) faded. None while its track shows its keyframe rows. */
export function ClipMarks(props: { clip: RowClip; row: TimelineRow; x: (t: number) => number }) {
  const c = props.clip;
  const shift = () => {
    const m = moveDraft();
    return m?.element === c.element || m?.members?.includes(c.element) ? m : null;
  };
  const open = () => !!opened()[props.row.id] && keyedOf(props.row, selection()) === c.element;
  const picked = () => selection()?.layer === c.element;
  const look = () => LOOK[labelOfClip(c)];
  return (
    <If when={c.marks?.length && !open()}>
      <View class="absolute top-0 left-0" style={{ transform: [{ translateY: shift()?.dy ?? 0 }], pointerEvents: 'none' }}>
        {(c.marks ?? []).map((k, i) => {
          const at = c.start + k.t;
          const inside = at >= c.start - 1e-6 && at <= c.end + 1e-6;
          return (
            <View
              class={`absolute ${inside ? '' : 'opacity-40'}`}
              style={{ left: props.x(at + (shift()?.by ?? 0)) - MARK / 2, top: laneHeight(props.row) - ROW_GAP / 2 - MARK, width: MARK, height: MARK }}
              testID={`timeline-clip-key-${c.element}-${i}`}
            >
              <Icon name={keyIcon(k.shape)} size={MARK} tone={picked() && inside ? 'background' : look().onTone} />
            </View>
          );
        })}
      </View>
    </If>
  );
}
/** A keyframe's mark along a clip's foot (px). */
const MARK = 10;

/** The name of the clip picked on a track, in its header beside the chevron and keyframe chip that open its values. */
export function PickedClipName(props: { row: TimelineRow }) {
  const k = () => keyRowOf(props.row);
  return (
    <If when={k()}>
      <Text
        class="max-w-24 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
        testID={`timeline-track-clip-${props.row.id}`}
      >
        {k()!.clips[0]?.name ?? layerName(k()!.id)}
      </Text>
    </If>
  );
}
