// The composition in TSX in the tab in front, as studio/features/tsx-phase.ts's state machine, sent to the project:
// reads with read_tsx, edits of a layer's nodes with write_tsx_nodes (docs/decisions/nodes.md TB7). The store opens it
// when a TSX tab comes in front, closes it when another does, and has it read again when the project changes.
// tsxOpen is what the preview and the tab column read: the file, its tree, and the revision the preview reloads on
// (it goes up only after the file was written).
import type { FrameEdit, GraphFile } from '../../core/node-places.ts';
import { formatOf, type TsxTree } from '../../core/tsx-tree.ts';
import { op } from '../api';
import { here, perScope, scoped, scopedComputed, type Win } from '../scope';
import { CLOSED, step, type TsxEdit, type TsxEvent, type TsxSend, type TsxState } from './tsx-phase';

export const tsxState = scoped<TsxState>(CLOSED);

/** The composition in TSX open in front: its file, its tree as last read or written, and its revision. */
export const tsxOpen = scopedComputed((): { path: string; tree: TsxTree; revision: number } | null => {
  const s = tsxState();
  return s.path && s.tree ? { path: s.path, tree: s.tree, revision: s.revision } : null;
});

/** The composition in TSX's own format (core/tsx-tree.ts `formatOf`): what the play bar runs over while no timeline is
 * read for it. */
export const tsxFormat = scopedComputed(() => {
  const t = tsxOpen()?.tree;
  return t ? formatOf(t) : null;
});

/** Who waits for each edit made, in the order they were made: told true once it is written, false once refused. */
const waiting = perScope(() => ({ edits: [] as ((written: boolean) => void)[] }));

/** One event into the machine, and what it answers sent. */
export function tsxEvent(e: TsxEvent, s: Win = here()) {
  s.run(() => {
    const before = tsxState();
    const [after, out] = step(before, e);
    tsxState.set(after);
    const w = waiting(s);
    const answers = (n: number, written: boolean) => w.edits.splice(0, n).forEach((f) => f(written));
    if (e.type === 'edit' && before.phase !== 'ready') w.edits.pop()?.(false);
    if ((e.type === 'written' || e.type === 'refused') && before.flight && !before.flight.read && before.flight.n === e.n) answers(1, e.type === 'written');
    // a file that could not be read refuses the edits still to send; another file opened drops the edits of this one
    if (e.type === 'unread' && after.phase === 'failed') answers(w.edits.length, false);
    if (before.path !== after.path) answers(w.edits.length, false);
    for (const o of out) send(o, s);
  });
}

function send(o: TsxSend, s: Win) {
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err));
  if (o.type === 'read')
    void op<{ tree: TsxTree; text: string; places?: GraphFile | null }>('read_tsx', { path: o.path }, s).then(
      (r) => tsxEvent({ type: 'read', n: o.n, tree: r.tree, text: r.text, places: r.places ?? null }, s),
      (err) => tsxEvent({ type: 'unread', n: o.n, why: why(err) }, s),
    );
  else
    void op<{ tree: TsxTree; text: string; places?: GraphFile | null }>(
      'sets' in o.edit ? 'set_tsx_attrs' : 'set' in o.edit ? 'set_tsx_attr' : 'write_tsx_nodes',
      'sets' in o.edit
        ? { path: o.path, sets: o.edit.sets }
        : 'set' in o.edit
          ? { path: o.path, ...o.edit.set }
          : { path: o.path, layer: o.edit.layer, edit: o.edit.edit },
      s,
    ).then(
      (r) => tsxEvent({ type: 'written', n: o.n, tree: r.tree, text: r.text, places: r.places }, s),
      (err) => tsxEvent({ type: 'refused', n: o.n, why: why(err) }, s),
    );
}

/** An edit of a layer's nodes, or an attribute of an element (set_tsx_attr: a layer's parent or matte), in the file open
 * in front: true once it is written, false once refused (the tab column says why). A slider let go hands this to the
 * preview's untune, so the stage keeps the tuned value until it loads the written one. */
export function editTsx(edit: TsxEdit, s: Win = here()): Promise<boolean> {
  return new Promise((done) => {
    waiting(s).edits.push(done);
    tsxEvent({ type: 'edit', edit }, s);
  });
}

/** Boxes put where they were let go, and a frame drawn, moved, resized, renamed or deleted, in the graph view of the
 * file open in front: place_nodes writes graph.json alone (no frame changes), in one write, and its answer is the places
 * now. True once written, false when refused or no file is open. */
export function placeTsx(
  layer: string,
  change: { at?: Record<string, { x: number; y: number }>; frame?: FrameEdit | FrameEdit[] },
  s: Win = here(),
): Promise<boolean> {
  const path = s.run(() => tsxState().path);
  if (!path) return Promise.resolve(false);
  return op<{ path: string; places: GraphFile }>('place_nodes', { path, layer, ...change }, s).then(
    (r) => {
      tsxEvent({ type: 'placed', path: r.path, places: r.places }, s);
      return true;
    },
    () => false,
  );
}
