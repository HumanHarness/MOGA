// A clip's edge held under the hand on the timeline panel (timeline-panel.tsx): the `edge` adapter of held-value.ts. While
// it is dragged the panel and preview show the trim. The playhead follows the edge only when enabled.
// Letting go writes one trim_elements, against the version
// the rows were read at, so a change made meanwhile elsewhere is refused and said, never written over. The rows keep the
// dragged edge until they have read the trim back. Modelled in formal/timeline-held/TimelineHeld.tla.
// A clip's body dragged moves it the same way (`move`): drawn over (and, in a track composition, onto the track under
// the hand, or a new track on the line between two) while held, one move_elements when let go.
// Design: docs/decisions/timeline.md#held.
import { untracked } from 'nsh';
import { rpc } from '../api';
import { edgePreview } from './timeline-edge-follow';
import { refresh, tell } from '../store';
import { here, scoped, scopedComputed, scopedLinked } from '../scope';
import { rows, rowsOf } from './timeline-rows';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { tuneAll, untune } from './preview-stage';
import { errorWords } from './error-words';

/** A clip's edge being dragged: which clip and edge, where that edge was, and the version of the rows it was pressed on. */
/** `ripple` (track compositions): what comes after moves with the edge (Ctrl/⌘ held, or the magnetic main track). */
export type EdgeDrag = { composition: string; element: string; edge: 'head' | 'tail'; at: number; fps: number; version: string | null; ripple?: boolean };

/** The edge shown for a clip while it is held or being written (seconds on the composition's clock); null shows the
 * document's. */
export const edgeDraft = scoped<{ element: string; edge: 'head' | 'tail'; at: number } | null>(null);

const frameOf = (t: number, fps: number) => Math.round(t * fps + 1e-9);

export function edgeHeld(d: EdgeDrag): Adapter {
  const w = here();
  const preview = edgePreview(w);
  const show = (at: number | null) => w.run(() => edgeDraft.set(at === null ? null : { element: d.element, edge: d.edge, at }));
  return {
    key: `${d.edge}:${d.element}`,
    frame: 'tuned',
    doc: () => d.at,
    draw: (to) => {
      show(Number(to));
      const by = frameOf(Number(to), d.fps) - frameOf(d.at, d.fps);
      w.run(() => tuneAll(by ? { $timeline: { edit: 'trim', elements: [d.element], edge: d.edge, by, ripple: d.ripple } } : {}));
      preview.draw(d, Number(to));
    },
    write: (to) => {
      const by = frameOf(Number(to), d.fps) - frameOf(d.at, d.fps);
      if (!by) return Promise.resolve(true);
      return rpc(
        'trim_elements',
        {
          composition: d.composition,
          elements: [d.element],
          edge: d.edge,
          by: `${by}f`,
          ...(d.ripple ? { ripple: true } : {}),
          ...(d.version ? { base: d.version } : {}),
        },
        w,
      ).then(
        () => true,
        (e: unknown) => {
          w.run(() => tell(errorWords(e)));
          return false;
        },
      );
    },
    // the rows keep the dragged edge until they have read the trim back
    settle: async (written) => {
      preview.end(d);
      const drawn = w.run(() => untune(written));
      if (await written.catch(() => false)) await w.run(refresh);
      await drawn;
    },
    drop: (v) => {
      const now = w.run(() => untracked(edgeDraft));
      if (now?.element === d.element && now.edge === d.edge && now.at === v) show(null);
    },
    undraw: () => {
      preview.end(d);
      show(null);
      void w.run(() => untune());
    },
  };
}

/** The edge moved under the hand to `to` (seconds on the composition's clock): drawn, nothing written. */
export const holdEdge = (d: EdgeDrag, to: number) => held().hold(edgeHeld(d), to);
/** The edge let go: written once, when it landed on another frame. */
export const dropEdge = (d: EdgeDrag) => held().commit(edgeHeld(d).key);
/** The drag given up: the clip keeps its edge. */
export const cancelEdge = (d: EdgeDrag) => held().cancel(edgeHeld(d).key);

/** A clip being dragged along the timeline: which clip, where it started, the version of the rows it was pressed on, and
 * whether its composition has tracks (where, with Ctrl/⌘ held, it pushes what it lands on later: insert; else it was
 * stopped against its neighbours, so it covers nothing). */
/** A clip being dragged: which clip (or a group layer's bar, its `members` moving with it), and the rows it was read
 * from. */
export type MoveDrag = { composition: string; element: string; members?: string[]; start: number; fps: number; version: string | null; tracks: boolean };

/** Where a clip is held: `by` seconds along, and onto `track` (null: its own), drawn `dy` points down to that lane: in a
 * track composition a track, pushing what it lands on later (insert, Ctrl/⌘ held); in a layer composition the row of
 * that element, which it takes in draw order (move_elements row). */
export type MoveTo = {
  by: number;
  track: string | null;
  dy: number;
  insert?: boolean;
  /** It takes out what it lands on, trimming what it covers in part (the upper half of a clip, timeline-halves.ts). */
  overwrite?: boolean;
  /** A new track at this place (counted from the bottom) takes it, drawn as a line `line` points down the lanes. */
  newTrack?: number;
  line?: number;
  /** It closes the gap it leaves (move_elements ripple): off the magnetic main track, or, with insert, taken out and
   * spliced back in on its own track (the lower half of a clip, timeline-halves.ts). */
  ripple?: boolean;
};

type MoveDraft = { element: string; members?: string[] } & MoveTo;
// Only a released move waits for new rows. Applying its offset to the new positions moves the clip twice
// while the stage is still loading. That load and a previous write coming back must leave a new drag alone.
const dragging = scoped<MoveDraft | null>(null);
const moveBase = scopedComputed(() => JSON.stringify([rowsOf(), rows()?.version]));
const submitted = scopedLinked<MoveDraft | null>(() => (moveBase(), null));
export const moveDraft = scopedComputed(() => dragging() ?? submitted());

const STAY: MoveTo = { by: 0, track: null, dy: 0 };

/** The `move` adapter: the clip drawn that far over (and onto that track) while held, one move_elements by whole frames
 * when let go, the rows keeping it there until they have read the move back. The playhead stays where it is. */
export function moveHeld(d: MoveDrag): Adapter {
  const w = here();
  let shown: MoveDraft | undefined;
  const clear = () =>
    w.run(() => {
      if (untracked(submitted) === shown) submitted.set(null);
      if (untracked(dragging) === shown) {
        dragging.set(null);
        void untune();
      }
    });
  return {
    key: `move:${d.element}`,
    frame: 'tuned',
    doc: () => STAY,
    draw: (to) => {
      const move = to as MoveTo;
      const draft = { element: d.element, ...(d.members ? { members: d.members } : {}), ...move };
      shown = draft;
      w.run(() => dragging.set(draft));
      const by = frameOf(move.by, d.fps);
      w.run(() =>
        tuneAll(
          by || move.track || move.newTrack !== undefined
            ? {
                $timeline: {
                  edit: 'move',
                  elements: d.members ?? [d.element],
                  by,
                  ...(move.track ? (d.tracks ? { track: move.track } : { row: move.track }) : {}),
                  ...(d.tracks && move.newTrack !== undefined ? { new_track: move.newTrack } : {}),
                  insert: d.tracks && move.insert,
                  overwrite: d.tracks && move.overwrite,
                  ripple: d.tracks && move.ripple,
                },
              }
            : {},
        ),
      );
    },
    write: (to) => {
      const { by, track, insert, overwrite, newTrack, ripple } = to as MoveTo;
      const frames = frameOf(by, d.fps);
      const fresh = d.tracks && newTrack !== undefined;
      if (!frames && !track && !fresh) return Promise.resolve(true);
      return rpc(
        'move_elements',
        {
          composition: d.composition,
          elements: d.members ?? [d.element],
          by: frames,
          ...(track ? (d.tracks ? { track } : { row: track }) : {}),
          ...(fresh ? { new_track: newTrack } : {}),
          ...(d.tracks && insert ? { insert: true } : {}),
          ...(d.tracks && overwrite && !insert ? { overwrite: true } : {}),
          ...(d.tracks && ripple && (track || fresh || insert) ? { ripple: true } : {}),
          ...(d.version ? { base: d.version } : {}),
        },
        w,
      ).then(
        () => true,
        (e: unknown) => {
          w.run(() => tell(errorWords(e)));
          return false;
        },
      );
    },
    settle: async (written) => {
      const drawn = w.run(() => {
        if (shown && untracked(dragging) === shown) {
          submitted.set(shown);
          dragging.set(null);
        }
        return untune(written);
      });
      if (await written.catch(() => false)) await w.run(refresh);
      await drawn;
    },
    drop: clear,
    undraw: clear,
  };
}

/** The clip moved under the hand: drawn, nothing written. */
export const holdMove = (d: MoveDrag, to: MoveTo) => held().hold(moveHeld(d), to);
/** The clip let go: written once, when it moved a frame or more or onto another track. */
export const dropMove = (d: MoveDrag) => held().commit(moveHeld(d).key);
/** The drag given up: the clip stays. */
export const cancelMove = (d: MoveDrag) => held().cancel(moveHeld(d).key);

/** A clip being slipped (Alt held as its body is dragged, on a clip that plays a source): which clip, and the version of
 * the rows it was pressed on. It stays in place; only what it shows of its source moves. */
export type SlipDrag = { composition: string; element: string; fps: number; version: string | null };

/** How far a clip is slipped while held or being written (seconds of the timeline, positive: its source from later). */
export const slipDraft = scoped<{ element: string; by: number } | null>(null);

/** The `slip` adapter: the shift drawn on the clip while held, one slip_elements by whole frames when let go. */
export function slipHeld(d: SlipDrag): Adapter {
  const w = here();
  const show = (by: number | null) => w.run(() => slipDraft.set(by === null ? null : { element: d.element, by }));
  return {
    key: `slip:${d.element}`,
    frame: 'tuned',
    doc: () => 0,
    draw: (v) => {
      show(Number(v));
      const by = frameOf(Number(v), d.fps);
      w.run(() => tuneAll(by ? { $timeline: { edit: 'slip', elements: [d.element], by } } : {}));
    },
    write: (by) => {
      const frames = frameOf(by as number, d.fps);
      if (!frames) return Promise.resolve(true);
      return rpc('slip_elements', { composition: d.composition, elements: [d.element], by: frames, ...(d.version ? { base: d.version } : {}) }, w).then(
        () => true,
        (e: unknown) => {
          w.run(() => tell(errorWords(e)));
          return false;
        },
      );
    },
    settle: async (written) => {
      const drawn = w.run(() => untune(written));
      if (await written.catch(() => false)) await w.run(refresh);
      await drawn;
    },
    drop: (v) => {
      const now = w.run(() => untracked(slipDraft));
      if (now?.element === d.element && now.by === v) show(null);
    },
    undraw: () => {
      show(null);
      void w.run(() => untune());
    },
  };
}

/** The clip slipped under the hand: drawn, nothing written. */
export const holdSlip = (d: SlipDrag, by: number) => held().hold(slipHeld(d), by);
/** The slip let go: written once, when it moved a frame or more. */
export const dropSlip = (d: SlipDrag) => held().commit(slipHeld(d).key);
/** The slip given up. */
export const cancelSlip = (d: SlipDrag) => held().cancel(slipHeld(d).key);

/** A field whose preview changes the source of a frame, with the same handoff as a timeline drag. */
export function heldField<T>(
  key: string,
  read: () => T,
  show: (v: T | null) => void,
  over: (v: T) => Record<string, Record<string, unknown>>,
  save: (v: T) => Promise<boolean>,
) {
  const w = here();
  const adapter = (): Adapter => {
    const from = read();
    return {
      key,
      frame: 'tuned',
      doc: () => from,
      draw: (v) =>
        w.run(() => {
          show(v as T);
          tuneAll(over(v as T));
        }),
      write: (v) => w.run(() => save(v as T)),
      settle: (written) => w.run(() => untune(written)),
      drop: () => w.run(() => show(null)),
      undraw: () =>
        w.run(() => {
          show(null);
          void untune();
        }),
    };
  };
  const move = (v: T) => held().hold(adapter(), v);
  return {
    move,
    commit: () => held().commit(key),
    end: (v: T) => {
      move(v);
      return held().commit(key);
    },
    cancel: () => held().cancel(key),
  };
}
