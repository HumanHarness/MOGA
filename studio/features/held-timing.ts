// A clip's edge held under the hand on the timeline panel (timeline-panel.tsx): the `edge` adapter of held-value.ts. While
// it is dragged only the panel and the playhead move (the playhead to the frame at that edge, so the stage shows where the
// clip will start or end; the panel puts it back when let go); letting go writes one trim_elements, against the version
// the rows were read at, so a change made meanwhile elsewhere is refused and said, never written over. The rows keep the
// dragged edge until they have read the trim back. Modelled in formal/timeline-held/TimelineHeld.tla.
// Design: docs/decisions/timeline.md#held.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { playhead, refresh, tell } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';

/** A clip's edge being dragged: which clip and edge, where that edge was, and the version of the rows it was pressed on. */
export type EdgeDrag = { composition: string; element: string; edge: 'head' | 'tail'; at: number; fps: number; version: string | null };

/** The edge shown for a clip while it is held or being written (seconds on the composition's clock); null shows the
 * document's. */
export const edgeDraft = scoped<{ element: string; edge: 'head' | 'tail'; at: number } | null>(null);

const frameOf = (t: number, fps: number) => Math.round(t * fps + 1e-9);

/** Whether an error is the base check refusing: the clip was changed since the rows were read. */
export const changedSince = (e: unknown) => /changed since/.test(String((e as Error)?.message ?? e));

export function edgeHeld(d: EdgeDrag): Adapter {
  const w = here();
  const show = (at: number | null) => w.run(() => edgeDraft.set(at === null ? null : { element: d.element, edge: d.edge, at }));
  return {
    key: `${d.edge}:${d.element}`,
    doc: () => d.at,
    draw: (to) => {
      show(Number(to));
      // the stage shows the frame at that edge: the first the clip will show, or its last
      w.run(() => playhead.set(Math.max(0, d.edge === 'head' ? Number(to) : Number(to) - 1 / d.fps)));
    },
    write: (to) => {
      const by = frameOf(Number(to), d.fps) - frameOf(d.at, d.fps);
      if (!by) return Promise.resolve(true);
      return rpc(
        'trim_elements',
        { composition: d.composition, elements: [d.element], edge: d.edge, by: `${by}f`, ...(d.version ? { base: d.version } : {}) },
        w,
      ).then(
        () => true,
        (e: unknown) => {
          w.run(() => tell(changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e)));
          return false;
        },
      );
    },
    // the rows keep the dragged edge until they have read the trim back
    settle: async (written) => {
      if (!(await written.catch(() => false))) return;
      await w.run(refresh);
    },
    drop: (v) => {
      const now = w.run(() => untracked(edgeDraft));
      if (now?.element === d.element && now.edge === d.edge && now.at === v) show(null);
    },
    undraw: () => show(null),
  };
}

/** The edge moved under the hand to `to` (seconds on the composition's clock): drawn, nothing written. */
export const holdEdge = (d: EdgeDrag, to: number) => held().hold(edgeHeld(d), to);
/** The edge let go: written once, when it landed on another frame. */
export const dropEdge = (d: EdgeDrag) => held().commit(edgeHeld(d).key);
/** The drag given up: the clip keeps its edge. */
export const cancelEdge = (d: EdgeDrag) => held().cancel(edgeHeld(d).key);
