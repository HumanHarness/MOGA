// The timeline panel: the open composition's tracks (or, in a composition without tracks, its layers), top first, each
// a lane with its clips laid on the composition's clock and the playhead across them. A press on a clip picks it, as a
// press on the stage does; a clip's end is dragged to trim it (held-timing.ts): only the panel and the playhead move
// while it is held, and letting go writes one trim. Rows come from timeline_rows (timeline-rows.ts).
// Design: docs/decisions/timeline.md, docs/decisions/studio.md#timeline-panel.
import { signal, Text, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { registerPanel } from '../panels';
import { onScope } from '../scope';
import { composition, playhead, selection } from '../store';
import { scrubCursor } from '../ui/cursors';
import { Empty } from '../ui/surface';
import { inContent } from '../ui/zoom';
import { pickLayer } from './feedback';
import { cancelTail, dropTail, holdTail, tailDraft, type TailDrag } from './held-timing';
import { rows } from './timeline-rows';

export const TIMELINE = 'timeline';
const LANE = 28;
const LABEL = 88;
/** How wide the grip at a clip's end is. */
const GRIP = 8;

onScope(() => {
  registerPanel({
    id: TIMELINE,
    get title() {
      return tr('panel.timeline');
    },
    icon: 'chart-no-axes-gantt',
    place: 'sub',
    order: 5,
    render: () => <TimelinePane />,
  });
});

function TimelinePane() {
  const width = signal(0);
  const length = () => Math.max(rows()?.duration ?? 0, 1e-3);
  const x = (t: number) => (t / length()) * width();
  return (
    <If
      when={composition() && rows()?.rows.length}
      else={<Empty icon="chart-no-axes-gantt" title={tr('timeline.empty_title')} body={tr('timeline.empty_body')} />}
    >
      <View class="flex-1 flex-row px-(--space-2) py-(--space-1)" testID="timeline-panel">
        <View style={{ width: LABEL }}>
          {rows()!.rows.map((r) => (
            <View class="justify-center px-(--space-2)" style={{ height: LANE }}>
              <Text class="truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{r.label}</Text>
            </View>
          ))}
        </View>
        <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)} testID="timeline-lanes">
          {rows()!.rows.map((r) => (
            <Lane row={r} x={x} per={() => length() / Math.max(1, width())} />
          ))}
          <View class="absolute top-0 bottom-0 w-px bg-primary" style={{ left: x(playhead()), pointerEvents: 'none' }} testID="timeline-playhead" />
        </View>
      </View>
    </If>
  );
}

function Lane(props: { row: TimelineRow; x: (t: number) => number; per: () => number }) {
  return (
    <View class={`relative ${props.row.off ? 'opacity-50' : ''}`} style={{ height: LANE }} testID={`timeline-row-${props.row.id}`}>
      {props.row.clips.map((c) => (
        <Clip clip={c} locked={!!props.row.locked} x={props.x} per={props.per} />
      ))}
    </View>
  );
}

function Clip(props: { clip: RowClip; locked: boolean; x: (t: number) => number; per: () => number }) {
  const c = props.clip;
  const end = () => {
    const d = tailDraft();
    return d?.element === c.element ? d.end : c.end;
  };
  const picked = () => selection()?.layer === c.element;
  let x0 = 0;
  let at = 0;
  let drag: TailDrag | null = null;
  /** Let go: the playhead goes back to where it was before the drag showed the edge. */
  const done = () => {
    if (drag) playhead.set(at);
    drag = null;
  };
  const grip = {
    onStartShouldSetResponder: () => !props.locked,
    onResponderGrant: (e: GestureResponderEvent) => {
      const r = rows();
      if (!r) return;
      x0 = inContent(e).pageX;
      at = playhead();
      drag = { composition: composition(), element: c.element, end: c.end, fps: r.fps, version: r.version };
    },
    onResponderMove: (e: GestureResponderEvent) => {
      if (!drag) return;
      const f = 1 / drag.fps;
      const raw = drag.end + (inContent(e).pageX - x0) * props.per();
      // on whole frames, never shorter than one
      const to = Math.max(c.start + f, Math.round(raw * drag.fps) / drag.fps);
      holdTail(drag, to);
    },
    onResponderRelease: () => {
      if (drag) void dropTail(drag);
      done();
    },
    onResponderTerminate: () => {
      if (drag) cancelTail(drag);
      done();
    },
  };
  return (
    <View
      class={`absolute top-(--space-1) bottom-(--space-1) justify-center overflow-hidden rounded-(--radius-sm) px-(--space-2) ${picked() ? 'bg-primary/40' : 'bg-primary/20'}`}
      style={{ left: props.x(c.start), width: Math.max(2, props.x(end()) - props.x(c.start)) }}
      onStartShouldSetResponder={() => true}
      onResponderRelease={() => pickLayer('', c.element)}
      testID={`timeline-clip-${c.element}`}
    >
      <Text class="truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-foreground">{c.name ?? c.element}</Text>
      <If when={!props.locked}>
        <View
          class="absolute top-0 right-0 bottom-0"
          style={{ width: GRIP, cursor: scrubCursor(tailDraft()?.element === c.element) }}
          {...grip}
          testID={`timeline-tail-${c.element}`}
        >
          <View class="absolute top-0 right-0 bottom-0 w-1 bg-primary" />
        </View>
      </If>
    </View>
  );
}
