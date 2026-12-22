// A track's clip's keyframes, closed, on the timeline panel (timeline-panel.tsx): a chip at its bottom right counting
// them, as a layer's header does, which opens the clip's keyed values under its track (docs/decisions/timeline.md §7.4:
// keyframes belong to the clip and travel with it). Diamonds along every clip told little and crowded the lanes.
import { Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { here } from '../scope';
import { selection } from '../store';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { chipLabel, keyRowOf, toggleOpen } from './timeline-keys';
import { layerName } from './labels';
import { keyedElements, keyedOf, opened } from './timeline-rows';
import { pickClip } from './timeline-depth';

export { LANE } from './timeline-track-height';

/** A track's keyed clip's keyframe count, at its bottom right inside it (so it moves and trims with it): pressed, the
 * clip is picked and its track opens the values that have keyframes (pressed again, they close). None on a clip too
 * short to hold it. */
export function ClipKeyChip(props: { clip: RowClip; track: TimelineRow; width: number }) {
  const c = props.clip;
  const w = here();
  const on = () => opened()[props.track.id] === 'keyed' && keyedOf(props.track, selection()) === c.element;
  const press = () => {
    const mine = untracked(() => keyedOf(props.track, selection()) === c.element);
    if (!mine) pickClip(c.element, !!props.track.tsx?.filming);
    // another clip's keyed values were open: they give way to this one's, so the track stays open
    if (!mine && untracked(opened)[props.track.id] === 'keyed') opened.set({ ...untracked(opened), [props.track.id]: 'all' });
    toggleOpen(props.track.id, 'keyed', w, keyedElements(props.track, untracked(selection)));
  };
  return (
    <If when={c.keys && props.width >= MIN_CLIP}>
      {/* takes the press itself, so the clip under it does not pick or drag on it */}
      <View class="absolute" style={{ right: INSET, bottom: INSET }} onStartShouldSetResponder={() => true}>
        <Press
          onPress={press}
          accessibilityLabel={chipLabel(c.keys!)}
          tooltip={<Hint>{chipLabel(c.keys!)}</Hint>}
          class={`flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) ${on() ? 'bg-secondary-container' : 'bg-surface-container-highest hover:bg-accent'}`}
          style={{ height: CHIP }}
          testID={`timeline-clip-keys-${c.element}`}
        >
          <Icon name="diamond" size={10} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />
          <Text class={`text-(length:--type-label-small) leading-(--type-label-small-line) ${on() ? 'text-on-secondary-container' : 'text-muted-foreground'}`}>
            {c.keys!.values}
          </Text>
        </Press>
      </View>
    </If>
  );
}
/** The chip's height, its inset from the clip's corner (clear of its trim grip), and the shortest clip that shows it (px). */
const CHIP = 18;
const INSET = 8;
const MIN_CLIP = 48;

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
