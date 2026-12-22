// Where a new track goes on the lanes (timeline-new-track.ts, issue 2166): a clip held, or a library item carried, on
// the line between two tracks or above the top one draws a line there.
import { View } from 'nsh';
import { moveDraft } from './held-timing';
import { dropHint } from './timeline-drop';

export function NewTrackLine() {
  const line = () => moveDraft()?.line ?? dropHint()?.line ?? null;
  return (
    <If when={line() !== null}>
      <View
        class="absolute right-0 left-0 bg-primary"
        style={{ top: Math.max(0, line()! - 1), height: 2, pointerEvents: 'none' }}
        testID="timeline-new-track-line"
      />
    </If>
  );
}
