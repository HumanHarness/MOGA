// What a thing carried over the timeline's lanes would do, drawn on them: where a new track goes (a clip held, a library
// item or a file carried, timeline-new-track-line.tsx) and the lane an effect card would go on (effect-drop-cue.tsx).
import { LaneEffectCue } from './effect-drop-cue';
import { NewTrackLine } from './timeline-new-track-line';

export function LaneDropHints() {
  return (
    <>
      <LaneEffectCue />
      <NewTrackLine />
    </>
  );
}
