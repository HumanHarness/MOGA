// A track's volume on a track composition's timeline (docs/decisions/timeline.md §7.12): in its header, under its
// switches, once the track is tall enough to hold a second line (the large size). A number in decibels, from silent
// (−∞) to +6 dB, dragged across or typed in; held under the hand and written once when let go (held-track-volume.ts),
// as set_track's volume (a gain every sound on the track is multiplied by, so it is heard in the export too). Beside it,
// the track's meter (timeline-track-meter.tsx).
import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { here } from '../scope';
import { Icon } from '../ui/icon';
import { NumberField } from '../ui/scrub';
import { holdTrackVolume, setTrackVolume, volumeDraft } from './held-track-volume';
import { laneHeight } from './timeline-track-height';
import { TrackMeter } from './timeline-track-meter';

/** The volume's ends (dB): its bottom is silent, its top +6 dB (a gain of 2, set_track's most). */
const FLOOR = -60;
const TOP = 6;
/** The height a track needs for its fader's line under its switches (px): the large size's. */
export const FADER_ROOM = 56;

const dbOf = (gain: number) => (gain <= 0 ? FLOOR : Math.max(FLOOR, Math.min(TOP, 20 * Math.log10(gain))));
const gainOf = (db: number) => (db <= FLOOR ? 0 : Math.min(2, +(10 ** (db / 20)).toFixed(3)));
/** How a level reads: `−∞` silent, else its dB to a tenth, signed. */
export const dbWords = (gain: number) => {
  if (gain <= 0) return '−∞ dB';
  const db = Math.round(20 * Math.log10(gain) * 10) / 10;
  return db === 0 ? '0 dB' : `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(1)} dB`;
};

/** Whether a track's header has room for its fader. */
export const hasFader = (r: TimelineRow) => laneHeight(r) >= FADER_ROOM;

/** A track's volume: its level in decibels, dragged across or typed in (the track's mute is its switch above, so this
 * line holds no speaker of its own), its meter, and a way back to 0 dB while it is set elsewhere. */
export function TrackFader(props: { row: TimelineRow }) {
  const w = here();
  const at = () => ({ track: props.row.id, w });
  // while held, the level under the pointer; else the track's
  const gain = () => volumeDraft(props.row.id) ?? props.row.volume ?? 1;
  return (
    <View class={`flex-row items-center gap-(--space-1) px-(--space-2) ${props.row.muted ? 'opacity-60' : ''}`} testID={`timeline-fader-${props.row.id}`}>
      <NumberField
        value={dbOf(gain())}
        shown={gain() <= 0 ? '−∞' : undefined}
        min={FLOOR}
        max={TOP}
        step={0.1}
        displayDecimals={1}
        label={tr('timeline.track_volume')}
        onChange={(db) => holdTrackVolume(at(), gainOf(db))}
        onEnd={(db) => void setTrackVolume(at(), gainOf(db))}
        testID={`timeline-volume-${props.row.id}`}
      />
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">dB</Text>
      <TrackMeter row={props.row} />
      <If when={gain() !== 1}>
        <Press
          class="h-6 w-6 items-center justify-center rounded-(--radius-xs) hover:bg-surface-container-highest"
          onPress={() => void setTrackVolume(at(), 1)}
          accessibilityLabel={tr('timeline.track_volume_reset')}
          testID={`timeline-volume-reset-${props.row.id}`}
        >
          <Icon name="rotate-ccw" size={12} tone="muted-foreground" />
        </Press>
      </If>
    </View>
  );
}
