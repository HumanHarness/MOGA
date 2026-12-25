// A clip's edge held under the hand on the timeline panel (timeline-panel.tsx): the `edge` adapter of held-value.ts. While
// it is dragged the panel and preview show the trim. The playhead follows the edge only when enabled.
// Letting go writes one trim_elements, against the version
// the rows were read at, so a change made meanwhile elsewhere is refused and said, never written over. The rows keep the
// dragged edge until they have read the trim back. Modelled in formal/timeline-held/TimelineHeld.tla, and what is
// drawn once a move is let go in MoveHandover.tla.
// A clip's body dragged moves it the same way (`move`): drawn over (and, in a track composition, onto the track under
// the hand, or a new track on the line between two) while held, one move_elements when let go.
// Design: docs/decisions/timeline.md#held.
import { untracked } from 'nsh';
import { edgePreview } from './timeline-edge-follow';
import { refresh, tell } from '../store';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { held, picture, type Adapter, type Overrides } from './held-stage';
import { errorWords } from './error-words';
import { writeOnRows } from './own-writes';
import { landWithRows, movesClips, rows, rowsOf } from './timeline-rows';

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
  return picture({
    key: `${d.edge}:${d.element}`,
    doc: () => d.at,
    draw: (to): Overrides => {
      show(Number(to));
      const by = frameOf(Number(to), d.fps) - frameOf(d.at, d.fps);
      preview.draw(d, Number(to));
      return by ? { $timeline: { edit: 'trim', elements: [d.element], edge: d.edge, by, ripple: d.ripple } } : {};
    },
    write: (to) => {
      preview.end(d);
      const by = frameOf(Number(to), d.fps) - frameOf(d.at, d.fps);
      if (!by) return Promise.resolve(true);
      return writeOnRows(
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
        () => {
          // the edge is drawn from the rows' clip: rows that have the trim, a ripple's moved end too, draw it twice, so
          // it stops in the batch that shows them (#2459)
          const at = Number(to);
          const land = () => {
            const now = untracked(edgeDraft);
            if (now?.element === d.element && now.edge === d.edge && now.at === at) show(null);
          };
          landWithRows(() => w.run(land), w, !!d.ripple);
          return true;
        },
        (e: unknown) => {
          w.run(() => tell(errorWords(e)));
          return false;
        },
      );
    },
    // the rows keep the dragged edge until they have read the trim back
    refresh,
    drop: (v) => {
      const now = w.run(() => untracked(edgeDraft));
      if (now?.element === d.element && now.edge === d.edge && now.at === v) show(null);
    },
    undraw: () => {
      preview.end(d);
      show(null);
    },
  });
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
export type MoveDrag = {
  composition: string;
  ifOrigin?: string;
  element: string;
  members?: string[];
  start: number;
  fps: number;
  version: string | null;
  tracks: boolean;
  /** This window's own move of it let go before, which the rows it was pressed on do not have yet (aheadOf). */
  ahead?: Ahead;
};

/** A move let go and written, until the rows have it: where it was let go (from where those rows had the clip), and once
 * written the commits that put it there (its own and those of the moves it went on from); null: it was refused. */
export type Ahead = { to: MoveTo; written: Promise<string[] | null> };
const aheads = perScope(() => new Map<string, Ahead>());
/** The move of this clip this window let go that its rows do not have yet: a drag taken again goes on from there, not
 * from where the rows still have it, and is written as far from there (#2457). */
export const aheadOf = (element: string, w = here()): Ahead | undefined => aheads(w).get(element);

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

/** `from`: where what it moves started when it was last held, the start `by` is from. */
type MoveDraft = { element: string; members?: string[]; from: number } & MoveTo;
/** Where the rows have what a move of `m` moves: its row and start; in a layer composition also on which side of the row
 * it goes to (`row`) it is. Not how many rows are above it: another may add one. */
const placeOf = (m: MoveDraft, row: string | null) => {
  const moved = [m.element, ...(m.members ?? [])];
  const all = rows()?.rows ?? [];
  const to = row === null ? -1 : all.findIndex((r) => r.id === row);
  const at = all.flatMap((r, i) => r.clips.filter((c) => moved.includes(c.element)).map((c) => [r.id, c.element, c.start, to >= 0 && i < to]));
  return JSON.stringify([rowsOf(), at]);
};
// A released move (`to`, the value written) is drawn from where the rows had it as it was let go (`from`), so rows that
// have it elsewhere end it, even before the write is answered. Rows that changed something else leave it, as does a new
// drag, which nothing but its own end clears; that drag given up shows the released move again, from the same place.
const dragging = scoped<MoveDraft | null>(null);
const submitted = scoped<{ to: MoveTo; draft: MoveDraft; row: string | null; from: string } | null>(null);
/** Where a clip is drawn while it is held or being written, from where the rows have it; null: where it is. */
export const moveDraft = scopedComputed(() => {
  const s = submitted();
  return dragging() ?? (s && placeOf(s.draft, s.row) === s.from ? s.draft : null);
});
/** How far what the draft moves is drawn over the rows as they are now: `by` is from where it started as it was last
 * held, and rows read since, which have a move of it let go before, put it further along already (#2457). */
export const moveBy = scopedComputed(() => {
  const m = moveDraft();
  if (!m) return 0;
  const moved = m.members ?? [m.element];
  const starts = (rows()?.rows ?? []).flatMap((r) => r.clips.filter((c) => moved.includes(c.element)).map((c) => c.start));
  return starts.length ? m.by + m.from - Math.min(...starts) : m.by;
});

const STAY: MoveTo = { by: 0, track: null, dy: 0 };

/** The `move` adapter: the clip drawn that far over (and onto that track) while held, one move_elements by whole frames
 * when let go, the rows keeping it there until they have read the move back. The playhead stays where it is. */
export function moveHeld(d: MoveDrag): Adapter {
  const w = here();
  let shown: { to: MoveTo; draft: MoveDraft } | undefined;
  const letGo = () => {
    if (untracked(dragging) === shown?.draft) dragging.set(null);
  };
  /** The write of `to` came back, whatever has been held since. */
  const over = (to: MoveTo) =>
    w.run(() => {
      if (untracked(submitted)?.to === to) submitted.set(null);
    });
  return picture({
    key: `move:${d.element}`,
    doc: () => STAY,
    draw: (to): Overrides => {
      const move = to as MoveTo;
      const draft = { element: d.element, ...(d.members ? { members: d.members } : {}), from: d.start, ...move };
      shown = { to: move, draft };
      dragging.set(draft);
      const by = frameOf(move.by, d.fps);
      return by || move.track || move.newTrack !== undefined
        ? {
            $timeline: {
              edit: 'move',
              elements: d.members ?? [d.element],
              by,
              // where it started as it was held: a stage that loads an earlier move of it meanwhile moves it the rest of the way
              from: frameOf(d.start, d.fps),
              ...(move.track ? (d.tracks ? { track: move.track } : { row: move.track }) : {}),
              ...(d.tracks && move.newTrack !== undefined ? { new_track: move.newTrack } : {}),
              insert: d.tracks && move.insert,
              overwrite: d.tracks && move.overwrite,
              ripple: d.tracks && move.ripple,
            },
          }
        : {};
    },
    write: (to) => {
      const move = to as MoveTo;
      const { by, track, insert, overwrite, newTrack, ripple } = move;
      const fresh = d.tracks && newTrack !== undefined;
      // these change the clips it lands on or leaves too
      const changes = d.tracks && !!(insert || overwrite || ripple);
      // taken again before the rows had its last move: written from where that one put it, once that one was written
      const ahead = d.ahead;
      // rows that have it elsewhere than it was let go over have it, as they end its drawing (moveDraft); over a move
      // on its way, they may have only that one, so it is shown once it landed
      const draft = { element: d.element, ...(d.members ? { members: d.members } : {}), from: d.start, ...move };
      const onRow = d.tracks ? null : move.track;
      const before = w.run(() => untracked(() => placeOf(draft, onRow)));
      const moved = movesClips([d.element, ...(d.members ?? [])], changes, w, () => !ahead && placeOf(draft, onRow) !== before);
      // only the commits the move goes on from are its own: another own edit that moved the clip (a trim, an insert
      // before it) is not in the rows it was let go over, so a move worked out on them is refused for it
      const send = (chain: string[] | null) => {
        const from = chain ? ahead!.to : STAY;
        // on a track it went to, it is named by that track; the track it is let go on is where the rows have it if none
        const row = d.element.slice(0, d.element.indexOf('/'));
        const now = d.tracks && from.track ? [`${from.track}${d.element.slice(row.length)}`] : (d.members ?? [d.element]);
        const onto = d.tracks && from.track ? ((track ?? row) === from.track ? null : (track ?? row)) : track;
        return writeOnRows(
          'move_elements',
          {
            composition: d.composition,
            ...(d.ifOrigin ? { ifOrigin: d.ifOrigin } : {}),
            elements: now,
            by: frameOf(by, d.fps) - frameOf(from.by, d.fps),
            ...(onto ? (d.tracks ? { track: onto } : { row: onto }) : {}),
            ...(fresh ? { new_track: newTrack } : {}),
            ...(d.tracks && insert ? { insert: true } : {}),
            ...(d.tracks && overwrite && !insert ? { overwrite: true } : {}),
            ...(d.tracks && ripple && (onto || fresh || insert) ? { ripple: true } : {}),
            ...(d.version ? { base: d.version } : {}),
            ...(d.version && chain?.length ? { own: chain } : {}),
          },
          w,
        ).then((r) => {
          // every write answers the commit it made (own-writes.ts)
          const version = (r as { version?: string } | null)?.version;
          return [...(chain ?? []), ...(version ? [version] : [])];
        });
      };
      const sent = ahead ? ahead.written.then(send) : send(null);
      const own = aheads(w);
      const written = sent.then(
        // `by` and `dy` are from where the rows had it: over rows that have the move they would move it again
        (chain) => (landWithRows(() => (moved(), over(move), own.get(d.element) === mine && own.delete(d.element)), w, changes), chain),
        (e: unknown) => {
          moved();
          over(move);
          if (own.get(d.element) === mine) own.delete(d.element);
          w.run(() => tell(errorWords(e)));
          return null;
        },
      );
      const mine: Ahead = { to: move, written };
      own.set(d.element, mine);
      return written.then((chain) => chain !== null);
    },
    onSubmit: () => {
      if (!shown || untracked(dragging) !== shown.draft) return;
      const { to, draft } = shown;
      // a drag given up over a move on its way: that move stays as it was let go, or lands with the rows
      if (to !== STAY && untracked(submitted)?.to !== to) {
        const row = d.tracks ? null : to.track;
        submitted.set({ to, draft, row, from: untracked(() => placeOf(draft, row)) });
      }
      dragging.set(null);
    },
    refresh,
    drop: (to) => {
      over(to as MoveTo);
      letGo();
    },
    undraw: letGo,
  });
}

/** The clip moved under the hand: drawn, nothing written. Back where the rows have it, it is not moved, whatever half or
 * key says how it would land. */
export const holdMove = (d: MoveDrag, to: MoveTo) =>
  held().hold(moveHeld(d), !frameOf(to.by, d.fps) && !to.track && !(d.tracks && to.newTrack !== undefined) ? STAY : to);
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
  return picture({
    key: `slip:${d.element}`,
    doc: () => 0,
    draw: (v): Overrides => {
      show(Number(v));
      const by = frameOf(Number(v), d.fps);
      return by ? { $timeline: { edit: 'slip', elements: [d.element], by } } : {};
    },
    write: (by) => {
      const frames = frameOf(by as number, d.fps);
      if (!frames) return Promise.resolve(true);
      return writeOnRows('slip_elements', { composition: d.composition, elements: [d.element], by: frames, ...(d.version ? { base: d.version } : {}) }, w).then(
        () => true,
        (e: unknown) => {
          w.run(() => tell(errorWords(e)));
          return false;
        },
      );
    },
    refresh,
    drop: (v) => {
      const now = w.run(() => untracked(slipDraft));
      if (now?.element === d.element && now.by === v) show(null);
    },
    undraw: () => {
      show(null);
    },
  });
}

/** The clip slipped under the hand: drawn, nothing written. */
export const holdSlip = (d: SlipDrag, by: number) => held().hold(slipHeld(d), by);
/** The slip let go: written once, when it moved a frame or more. */
export const dropSlip = (d: SlipDrag) => held().commit(slipHeld(d).key);
/** The slip given up. */
export const cancelSlip = (d: SlipDrag) => held().cancel(slipHeld(d).key);
