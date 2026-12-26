// A clip's edge on the timeline panel (timeline-panel.tsx), dragged to trim it (held-timing.ts): caught by a moment near
// it, else on whole frames, never shorter than a frame, never past the ends of a nested composition; in a track composition Ctrl/⌘ held (or the magnetic main
// track) ripples. With a clip's halves on (timeline-halves.tsx) each edge is two grips: the upper trims the clip alone,
// the lower ripples, and Ctrl/⌘ turns one into the other. The playhead can follow the edge while it is held.
import { View, type GestureResponderEvent } from 'nsh';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { heldBySource } from '../../core/tsx-source.ts';
import { bind } from '../scope';
import { clipPress } from './timeline-clip-press';
import { playhead, timelineComposition } from '../store';
import { TRIM } from '../ui/cursors';
import { togglesOne } from '../ui/held';
import { inContent } from '../ui/zoom';
import { cancelEdge, dropEdge, edgeDraft, holdEdge, type EdgeDrag } from './held-timing';
import { edgePreview } from './timeline-edge-follow';
import { rows } from './timeline-rows';
import { panelMoments, snapLine } from './timeline-snapping';
import { SNAP_PX, snapNear } from './timeline-snap';
import { toolNow } from './timeline-tools';
import { magneticOn, trackOfElement } from './timeline-gaps';
import { HALF_LOOK, halfOf, pointedHalf, type Half } from './timeline-halves';
import { Icon } from '../ui/icon';

/** How wide the grip at each end of a clip is. */
const GRIP = 6;

/** A clip's edge, dragged to trim it. */
export function Grip(props: { clip: RowClip; edge: 'head' | 'tail'; per: () => number; half?: Half }) {
  /** The clip as the rows have it now: the grip is kept while they read it again (#2457). */
  const c = () => props.clip;
  const edgeNow = () => (props.edge === 'head' ? c().start : c().end);
  let x0 = 0;
  /** Where the edge was when pressed: the pointer is read from there, whatever the rows say since. */
  let from = 0;
  let drag: EdgeDrag | null = null;
  let moments: number[] = [];
  const preview = edgePreview();
  const done = () => {
    if (drag) preview.end(drag);
    drag = null;
    snapLine.set(null);
  };
  const cancel = bind(() => {
    if (!drag) return;
    cancelEdge(drag);
    done();
  });
  const press = clipPress({
    grant: (e: GestureResponderEvent) => {
      const r = rows();
      if (!r) return;
      x0 = inContent(e).pageX;
      // taken again before the rows have its last trim: from where that one is drawn, as the person sees it
      const shown = edgeDraft();
      from = shown?.element === c().element && shown.edge === props.edge ? shown.at : edgeNow();
      drag = {
        composition: timelineComposition(),
        element: c().element,
        edge: props.edge,
        at: edgeNow(),
        fps: r.fps,
        version: r.version,
      };
      preview.begin(drag, press.terminate);
      // snap to the original playhead even when it follows the edge
      moments = panelMoments({ playhead: playhead(), skipClip: c().element });
    },
    move: (e: GestureResponderEvent) => {
      if (!drag) return;
      // the rows read again under the hand: the trim is written from where they have the edge now, against their version
      const r = rows();
      if (r && r.version !== drag.version) Object.assign(drag, { at: edgeNow(), version: r.version });
      const raw = from + (inContent(e).pageX - x0) * props.per();
      // caught by a moment near it, else on whole frames; never shorter than one
      const near = snapNear(raw, moments, SNAP_PX * props.per());
      // a nested composition's edge stops at its first and last frame, as in After Effects
      const snapped = heldBySource(c(), props.edge, Math.round((near ?? raw) * drag.fps) / drag.fps, drag.fps);
      snapLine.set(near !== null && Math.abs(near - snapped) < 0.5 / drag.fps ? near : null);
      const to = props.edge === 'head' ? Math.max(0, Math.min(c().end - f(), snapped)) : Math.max(c().start + f(), snapped);
      // in a track composition, the lower half, Ctrl/⌘ held (or the upper half with it), the Ripple trim tool or the
      // magnetic main track ripples: what comes after moves with the edge
      const lower = props.half ? halfOf(props.half, togglesOne(e.modifiers)) === 'in' : togglesOne(e.modifiers);
      drag.ripple = rows()?.layout === 'tracks' && (lower || toolNow() === 'ripple' || magneticOn(trackOfElement(c().element)));
      holdEdge(drag, to);
    },
    release: () => {
      if (drag) void dropEdge(drag);
      done();
    },
    terminate: cancel,
  });
  const f = () => 1 / (rows()?.fps ?? 30);
  return (
    <View
      class={`absolute ${props.half === 'over' ? 'top-0 h-1/2' : props.half === 'in' ? 'bottom-0 h-1/2' : 'top-0 bottom-0'} ${props.edge === 'head' ? 'left-0' : 'right-0'} ${props.half ? HALF_LOOK[props.half].hover : 'hover:bg-foreground/20'}`}
      style={{ width: GRIP, cursor: TRIM }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={press.grant}
      onResponderMove={press.move}
      onResponderRelease={press.release}
      onResponderTerminate={press.terminate}
      testID={`timeline-${props.edge}${props.half === 'in' ? '-in' : ''}-${c().element}`}
    />
  );
}

/** A press on one half of a clip's body: the clip's own handlers, told which half (timeline-halves.tsx). */
export type HalfPress = {
  grant: (e: GestureResponderEvent, half: Half) => void;
  move: (e: GestureResponderEvent) => void;
  release: () => void;
  terminate: () => void;
};

/** What a clip that is not locked takes presses on over its face: with its halves on, its upper and lower half (each
 * tinted under the pointer), then its edges, two grips each; else its edges alone. An inline composition trims only at
 * its tail. */
export function ClipGrips(props: { clip: RowClip; per: () => number; inline: boolean; halves: boolean; press: HalfPress }) {
  const edge = (e: 'head' | 'tail') => (
    <If when={props.halves} else={<Grip clip={props.clip} edge={e} per={props.per} />}>
      <Grip clip={props.clip} edge={e} per={props.per} half="over" />
      <Grip clip={props.clip} edge={e} per={props.per} half="in" />
    </If>
  );
  return (
    <>
      <If when={props.halves}>
        {(['over', 'in'] as const).map((h) => (
          <View
            class={`absolute left-0 right-0 h-1/2 flex-row items-center justify-end pr-(--space-2) ${h === 'over' ? 'top-0' : 'bottom-0'} ${HALF_LOOK[h].hover}`}
            onMouseEnter={() => pointedHalf.set({ element: props.clip.element, half: h })}
            onMouseLeave={() => pointedHalf()?.element === props.clip.element && pointedHalf()?.half === h && pointedHalf.set(null)}
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e: GestureResponderEvent) => props.press.grant(e, h)}
            onResponderMove={props.press.move}
            onResponderRelease={props.press.release}
            onResponderTerminate={props.press.terminate}
            testID={`timeline-clip-${h}-${props.clip.element}`}
          >
            <If when={pointedHalf()?.element === props.clip.element && pointedHalf()?.half === h}>
              <View class={`rounded-(--radius-xs) px-(--space-1) ${HALF_LOOK[h].mark}`} testID={`timeline-half-mark-${h}-${props.clip.element}`}>
                <Icon name={HALF_LOOK[h].icon} size={12} tone="background" />
              </View>
            </If>
          </View>
        ))}
      </If>
      <If when={!props.inline}>{edge('head')}</If>
      {edge('tail')}
    </>
  );
}
