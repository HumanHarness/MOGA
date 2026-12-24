// A track's level meter on a track composition's timeline (docs/decisions/timeline.md §7.12, issue 2234): beside its
// volume, how loud the track is at the playhead, in dBFS, as a mixer's meter beside its fader. Worked out from the peaks
// the waveforms draw (timeline-wave.tsx peakAt), not from the sound being played: the preview's sound is played in the
// stage, in the app or by the desktop's player, mixed into one output, and none of them can say what one track adds to
// it; the peaks give the same loudness at any moment, playing, paused or scrubbed, with nothing to send between
// threads. Each clip's peak over the last moment (the time since the playhead last moved while playing, a frame when
// not) is scaled by its volume there and the track's, the clips on the track summed as uncorrelated sounds; a muted
// track, or one another track's solo silences, reads silent. The highest of the last second stays marked.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { playhead, playing } from '../store';
import { frameRate } from './frame-rate';
import { here } from '../scope';
import { rows } from './timeline-rows';
import { meterOf, trackLevel } from './timeline-wave-math';
import { peakAt } from './timeline-wave';
import { volumeDraft } from './held-track-volume';

/** Where its colour turns amber, then red (dBFS), as on Resolve's and most mixers' meters. */
const LOUD = -12;
const HOT = -3;
/** How often the playhead follows the playing stage (s): preview-stage.ts HEAD_MS. */
const PLAYING_SPAN = 1 / 15;
/** How long the highest level stays marked (s of the composition). */
const HOLD_S = 1;

/** The highest level each track's meter marks, and where the playhead was when it was reached (s). */
const held = new Map<string, { m: number; at: number }>();

/** A track's meter: a bar from silent to full scale, green, then amber, then red, and the last second's highest. */
export function TrackMeter(props: { row: TimelineRow }) {
  const w = here();
  const silenced = () => {
    const r = props.row;
    return !!r.muted || (!r.solo && !!rows()?.rows.some((x) => x.solo));
  };
  const level = () => {
    if (silenced()) return 0;
    const span = playing() ? PLAYING_SPAN : 1 / frameRate();
    const gain = volumeDraft(props.row.id) ?? props.row.volume ?? 1;
    return trackLevel(props.row.clips, playhead(), span, gain, (wave, t, s) => peakAt(wave, t, s, w)) ?? 0;
  };
  const m = () => meterOf(level());
  const top = () => {
    const now = playhead();
    const h = held.get(props.row.id);
    const v = m();
    // a second of the composition, either way: so it holds the same played, scrubbed back or stepped
    if (!h || v >= h.m || Math.abs(now - h.at) > HOLD_S) held.set(props.row.id, { m: v, at: now });
    return held.get(props.row.id)!.m;
  };
  const loud = meterOf(10 ** (LOUD / 20));
  const hot = meterOf(10 ** (HOT / 20));
  // the bar in its three colours: each segment as much of its stretch as the level reaches
  const part = (from: number, to: number) => Math.max(0, Math.min(m(), to) - from) * 100;
  return (
    <View
      class="relative h-1.5 flex-1 overflow-hidden rounded-(--radius-full) bg-muted"
      style={{ maxWidth: 160 }}
      accessibilityLabel={tr('timeline.track_meter')}
      accessibilityValue={{ min: 0, max: 1, now: m() }}
      testID={`timeline-meter-${props.row.id}`}
    >
      <View class="absolute top-0 bottom-0 left-0 bg-label-green" style={{ width: `${part(0, loud)}%` }} />
      <View class="absolute top-0 bottom-0 bg-label-amber" style={{ left: `${loud * 100}%`, width: `${part(loud, hot)}%` }} />
      <View class="absolute top-0 bottom-0 bg-destructive" style={{ left: `${hot * 100}%`, width: `${part(hot, 1)}%` }} />
      <View
        class={`absolute top-0 bottom-0 w-0.5 ${top() >= hot ? 'bg-destructive' : 'bg-foreground'}`}
        style={{ left: `${Math.max(0, top() * 100 - 1)}%`, opacity: top() > 0 ? 0.6 : 0 }}
      />
    </View>
  );
}
