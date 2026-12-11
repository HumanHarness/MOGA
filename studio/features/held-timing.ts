// A clip's end held under the hand on the timeline panel (timeline-panel.tsx): the `tail` adapter of held-value.ts. While
// it is dragged only the panel and the playhead move (the playhead to the clip's last frame, so the stage shows the
// frame it will end on; the panel puts it back when let go); letting go writes one trim_elements, against the version the rows were read at, so a change
// made meanwhile elsewhere is refused and said, never written over. The rows keep the dragged end until they have read
// the trim back. Modelled in formal/timeline-held/TimelineHeld.tla. Design: docs/decisions/timeline.md#held.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { playhead, refresh, tell } from '../store';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';

/** A clip's end being dragged: which clip, where its end was, and the version of the rows it was pressed on. */
export type TailDrag = { composition: string; element: string; end: number; fps: number; version: string | null };

/** The end shown for a clip while it is held or being written; null shows the document's. */
export const tailDraft = scoped<{ element: string; end: number } | null>(null);

const frameOf = (t: number, fps: number) => Math.round(t * fps + 1e-9);

/** Whether an error is the base check refusing: the clip was changed since the rows were read. */
export const changedSince = (e: unknown) => /changed since/.test(String((e as Error)?.message ?? e));

export function tailHeld(d: TailDrag): Adapter {
  const w = here();
  const show = (end: number | null) => w.run(() => tailDraft.set(end === null ? null : { element: d.element, end }));
  return {
    key: `tail:${d.element}`,
    doc: () => d.end,
    draw: (to) => {
      show(Number(to));
      // the stage shows the clip's last frame where it would end
      w.run(() => playhead.set(Math.max(0, Number(to) - 1 / d.fps)));
    },
    write: (to) => {
      const by = frameOf(Number(to), d.fps) - frameOf(d.end, d.fps);
      if (!by) return Promise.resolve(true);
      return rpc(
        'trim_elements',
        { composition: d.composition, elements: [d.element], edge: 'tail', by: `${by}f`, ...(d.version ? { base: d.version } : {}) },
        w,
      ).then(
        () => true,
        (e: unknown) => {
          w.run(() => tell(changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e)));
          return false;
        },
      );
    },
    // the rows keep the dragged end until they have read the trim back
    settle: async (written) => {
      if (!(await written.catch(() => false))) return;
      await w.run(refresh);
    },
    drop: (v) => {
      const now = w.run(() => untracked(tailDraft));
      if (now?.element === d.element && now.end === v) show(null);
    },
    undraw: () => show(null),
  };
}

/** The end moved under the hand to `to` (seconds on the composition's clock): drawn, nothing written. */
export const holdTail = (d: TailDrag, to: number) => held().hold(tailHeld(d), to);
/** The end let go: written once, when it landed on another frame. */
export const dropTail = (d: TailDrag) => held().commit(tailHeld(d).key);
/** The drag given up: the clip keeps its end. */
export const cancelTail = (d: TailDrag) => held().cancel(tailHeld(d).key);
