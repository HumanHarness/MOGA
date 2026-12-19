// A clip's edge on the timeline panel (timeline-panel.tsx), dragged to trim it (held-timing.ts): caught by a moment near
// it, else on whole frames, never shorter than a frame; in a track composition Ctrl/⌘ held (or the magnetic main
// track) ripples. The playhead shows the frame at that edge while it is held, and comes back after.
import { View, type GestureResponderEvent } from 'nsh';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { playhead, timelineComposition } from '../store';
import { TRIM } from '../ui/cursors';
import { togglesOne } from '../ui/held';
import { inContent } from '../ui/zoom';
import { cancelEdge, dropEdge, holdEdge, type EdgeDrag } from './held-timing';
import { rows } from './timeline-rows';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear } from './timeline-snap';
import { toolNow } from './timeline-tools';
import { magneticOn, trackOfElement } from './timeline-gaps';

/** How wide the grip at each end of a clip is. */
const GRIP = 6;

/** A clip's edge, dragged to trim it: the playhead shows the frame at that edge while it is held, and comes back after. */
export function Grip(props: { clip: RowClip; edge: 'head' | 'tail'; per: () => number }) {
  const c = props.clip;
  let x0 = 0;
  let at = 0;
  let drag: EdgeDrag | null = null;
  let moments: number[] = [];
  const done = () => {
    if (drag) playhead.set(at);
    drag = null;
    snapLine.set(null);
  };
  const f = () => 1 / (rows()?.fps ?? 30);
  return (
    <View
      class={`absolute top-0 bottom-0 ${props.edge === 'head' ? 'left-0' : 'right-0'} hover:bg-foreground/20`}
      style={{ width: GRIP, cursor: TRIM }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        const r = rows();
        if (!r) return;
        x0 = inContent(e).pageX;
        at = playhead();
        drag = {
          composition: timelineComposition(),
          element: c.element,
          edge: props.edge,
          at: props.edge === 'head' ? c.start : c.end,
          fps: r.fps,
          version: r.version,
        };
        // the playhead as it was (the drag moves it to the edge) and the other clips' edges
        moments = panelMoments({ playhead: at, skipClip: c.element });
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        if (!drag) return;
        const raw = drag.at + (inContent(e).pageX - x0) * props.per();
        // caught by a moment near it, else on whole frames; never shorter than one
        const near = snapNear(raw, moments, SNAP_PX * props.per());
        snapLine.set(near);
        const snapped = Math.round((near ?? raw) * drag.fps) / drag.fps;
        const to = props.edge === 'head' ? Math.max(0, Math.min(c.end - f(), snapped)) : Math.max(c.start + f(), snapped);
        // in a track composition, Ctrl/⌘ held (or the magnetic main track) ripples: what comes after moves with the edge
        drag.ripple = rows()?.layout === 'tracks' && (togglesOne(e.modifiers) || toolNow() === 'ripple' || magneticOn(trackOfElement(c.element)));
        holdEdge(drag, to);
      }}
      onResponderRelease={() => {
        if (drag) void dropEdge(drag);
        done();
      }}
      onResponderTerminate={() => {
        if (drag) cancelEdge(drag);
        done();
      }}
      testID={`timeline-${props.edge}-${c.element}`}
    />
  );
}
