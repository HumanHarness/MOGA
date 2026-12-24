// Quick track edits from the playhead (#1890, docs/decisions/timeline.md §7.6): pick everything from the playhead on (on
// every track, or only the picked clip's), pick what is under the playhead, nudge what is picked a frame (ten with
// Shift), open a gap at the playhead (insert_gap), and ripple trim the picked clip's head or tail to the playhead. Each is
// a key action (shortcuts.ts) and a button of the timeline's tools (timeline-tools.tsx); each edit is one operation,
// one change, one undo.
import { untracked } from 'nsh';
import { rpc } from '../api';
import { here } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition, moveTarget } from '../store';
import { picksOf, pickWithStretch } from './feedback';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';
import { writeOnRows } from './own-writes';
import { deletable } from './delete-elements';

/** The gap Insert gap opens, in seconds. */
export const GAP_SECONDS = 1;

/** Every clip on the timeline with its row, a locked row's left out. */
function clips() {
  return (untracked(rows)?.rows ?? []).flatMap((row) => (row.locked ? [] : row.clips.map((c) => ({ row: row.id, ...c }))));
}

/** The row of the first picked clip, if one is. */
function pickedRow(): string | null {
  const ids = new Set(picksOf(untracked(selection)).map((p) => p.layer));
  const s = untracked(selection);
  if (s?.scope === 'layer') ids.add(s.layer);
  return clips().find((c) => ids.has(c.element))?.row ?? null;
}

/** Picks every clip that plays at or after the playhead (or `at`), the one under it included; `track`: only on the picked
 * clip's row (or `row`; nothing picked, every row). False when there is none. */
export function pickForward(track = false, at?: number, row?: string): boolean {
  const r = untracked(rows);
  if (!r) return false;
  const t = at ?? untracked(playhead);
  const only = track ? (row ?? pickedRow()) : null;
  const from = clips().filter((c) => c.end > t + 1e-6 && (!only || c.row === only));
  if (!from.length) return false;
  pickWithStretch(
    from.map((c) => ({ scene: '', layer: c.element })),
    t,
    Math.max(r.duration, ...from.map((c) => c.end)),
  );
  return true;
}

/** Picks the clips under the playhead, on every row. False when there is none. */
export function pickUnder(): boolean {
  const t = untracked(playhead);
  const under = clips().filter((c) => c.start <= t + 1e-6 && t < c.end - 1e-6);
  if (!under.length) return false;
  pickWithStretch(
    under.map((c) => ({ scene: '', layer: c.element })),
    Math.min(...under.map((c) => c.start)),
    Math.max(...under.map((c) => c.end)),
  );
  return true;
}

/** Moves what is picked `frames` frames (move_elements by), one change. False when nothing is picked. */
export function nudgePicked(frames: number, w = here()): boolean {
  const name = untracked(timelineComposition);
  const ids = deletable(untracked(selection));
  const r = untracked(rows);
  if (!name || !ids.length) return false;
  const target = moveTarget(name);
  if (!target) return false;
  void writeOnRows('move_elements', { ...target, elements: ids, by: frames, ...(r?.version ? { base: r.version } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** Opens a gap of GAP_SECONDS at the playhead (insert_gap) on the picked clip's track, else the bottom one, and every
 * track that syncs. False off a track composition. */
export function insertGap(w = here()): boolean {
  const name = untracked(timelineComposition);
  const r = untracked(rows);
  if (!name || r?.layout !== 'tracks') return false;
  const track = pickedRow();
  void rpc(
    'insert_gap',
    {
      composition: name,
      at: `${Math.round(untracked(playhead) * r.fps)}f`,
      length: `${Math.round(GAP_SECONDS * r.fps)}f`,
      ...(track ? { track } : {}),
      ...(r.version ? { base: r.version } : {}),
    },
    w,
  ).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** The picked clip's head or tail trimmed to the playhead with a ripple (trim_elements ripple): what comes after on the
 * tracks that sync moves with it, as Premiere's Q and W do. False when no clip is picked. */
export function rippleTrimToPlayhead(edge: 'head' | 'tail', w = here()): boolean {
  const name = untracked(timelineComposition);
  const s = untracked(selection);
  const r = untracked(rows);
  if (!name || s?.scope !== 'layer' || !r) return false;
  void writeOnRows(
    'trim_elements',
    {
      composition: name,
      elements: [s.layer],
      edge,
      to: `${Math.round(untracked(playhead) * r.fps)}f`,
      ...(r.layout === 'tracks' ? { ripple: true } : {}),
      ...(r.version ? { base: r.version } : {}),
    },
    w,
  ).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}
