// A track's height on a track composition's timeline (docs/decisions/timeline.md §7.9, issue 2168): its foot dragged
// up or down sizes it, and its menu sets a small, medium or large one; kept on this device, per composition and track
// (a taller track has room for stills and waveforms). A layer row keeps the lane's height.
import { signal, Storage, untracked, View, type GestureResponderEvent } from 'nsh';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { timelineComposition } from '../store';
import { ROW_DIVIDER } from '../ui/cursors';
import { inContent } from '../ui/zoom';
import { rows } from './timeline-rows';

const KEY = 'moga.timeline.track-heights';
/** A row's lane's height (px): every layer row's, and a track's unless it is sized. */
export const LANE = 32;
/** The quick sizes of a track's menu (px). Medium, a track's own, leaves 36 px under its clips' strip (CLIP_HEAD,
 * timeline-clip-face.tsx), where a still reads; small keeps the strip alone, large shows stills twice as big. */
export const TRACK_HEIGHTS = { small: 24, medium: 56, large: 96 } as const;
export type TrackSize = keyof typeof TRACK_HEIGHTS;
const MIN = 24;
const MAX = 160;

/** Each track's height, by `<composition>/<track>`; a track not in it is medium. */
const heights = signal<Record<string, number>>({});
void Storage.getItem(KEY)
  .then((v) => {
    if (!v) return;
    const kept = JSON.parse(v) as Record<string, unknown>;
    heights.set(Object.fromEntries(Object.entries(kept).filter((e): e is [string, number] => typeof e[1] === 'number')));
  })
  .catch(() => {
    /* a broken entry: every track at the lane's height */
  });

const keyOf = (track: string) => `${untracked(timelineComposition)}/${track}`;
const isTrack = (r: TimelineRow) => rows()?.layout === 'tracks' && !r.layer;

/** How tall a row's lane is: a track's as set on this device (medium unless set), anything else the lane's. */
export function laneHeight(r: TimelineRow): number {
  if (!isTrack(r)) return LANE;
  return heights()[`${timelineComposition()}/${r.id}`] ?? TRACK_HEIGHTS.medium;
}

/** Sets a track's height (px, kept between MIN and MAX), on this device (`keep` false: drawn only, while its foot is
 * dragged). */
export function setTrackHeight(track: string, h: number, keep = true) {
  const next = { ...untracked(heights), [keyOf(track)]: Math.round(Math.max(MIN, Math.min(MAX, h))) };
  heights.set(next);
  if (keep) void Storage.setItem(KEY, JSON.stringify(next));
}

/** The size a track's menu shows as picked, if its height is one of them. */
export const trackSize = (r: TimelineRow): TrackSize | null =>
  (Object.entries(TRACK_HEIGHTS).find(([, h]) => h === laneHeight(r))?.[0] as TrackSize | undefined) ?? null;

/** A track's foot: dragged up or down, it sizes the track (the row resize pointer). */
export function TrackFoot(props: { row: TimelineRow }) {
  let y0 = 0;
  let h0 = 0;
  return (
    <If when={isTrack(props.row)}>
      <View
        class="absolute right-0 bottom-0 left-0 hover:bg-primary/30"
        style={{ height: 4, cursor: ROW_DIVIDER }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: GestureResponderEvent) => {
          y0 = inContent(e).pageY;
          h0 = laneHeight(props.row);
        }}
        onResponderMove={(e: GestureResponderEvent) => setTrackHeight(props.row.id, h0 + inContent(e).pageY - y0, false)}
        onResponderRelease={() => setTrackHeight(props.row.id, laneHeight(props.row))}
        testID={`timeline-track-foot-${props.row.id}`}
      />
    </If>
  );
}
