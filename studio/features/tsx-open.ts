// The composition in TSX in the tab in front, as studio/features/tsx-phase.ts's state machine, sent to the project:
// reads with read_tsx, edits of a layer's nodes with write_tsx_nodes (docs/decisions/nodes.md TB7). The store opens it
// when a TSX tab comes in front, closes it when another does, and has it read again when the project changes.
// tsxOpen is what the preview and the tab column read: the file, its tree, and the revision the preview reloads on
// (it goes up only after the file was written).
import type { FrameEdit, GraphFile } from '../../core/node-places.ts';
import { formatOf, fpsOf, type TsxLines, type TsxTree } from '../../core/tsx-tree.ts';
import { tellError } from '../error-notice';
import { t as tr } from 'nsh/i18n';
import { op, rpc } from '../api';
import { here, perScope, retainForSave, scoped, scopedComputed, type Win } from '../scope';
import { flashFor } from './tsx-code';
import { loadRows } from './timeline-rows';
import { abandoned, CLOSED, step, type TsxEdit, type TsxEvent, type TsxSend, type TsxState } from './tsx-phase';

export const tsxState = scoped<TsxState>(CLOSED);

type Open = { path: string; tree: TsxTree; revision: number };
/** The composition in TSX open in front: its file, its tree as last read or written, and its revision. The same object
 * until one of them changes: a request sent or answered changes the state and none of these, and the panels that read
 * this work out every element's values again when it does (#1834). */
export const tsxOpen = scopedComputed((was: Open | null | undefined): Open | null => {
  const s = tsxState();
  if (!s.path || !s.tree) return null;
  return was && was.path === s.path && was.tree === s.tree && was.revision === s.revision ? was : { path: s.path, tree: s.tree, revision: s.revision };
});

/** Ids of nodes being added whose write has not come back, so the tree lacks them. */
export function addedIds(): string[] {
  const { flight, queue } = tsxState();
  return [flight, ...queue].flatMap((e) => (e && 'edit' in e && e.edit.edit === 'add' ? [e.edit.node.id] : []));
}

/** The fps the open file's times in frames count in (core/tsx-tree.ts fpsOf). */
export const tsxFps = scopedComputed(() => fpsOf(tsxState().tree ?? { root: [] }));

/** The composition in TSX's own format (core/tsx-tree.ts `formatOf`): what the play bar runs over while no timeline is
 * read for it. */
export const tsxFormat = scopedComputed(() => {
  const t = tsxOpen()?.tree;
  return t ? formatOf(t) : null;
});

/** What each element of the file holds lines of (ops/tsx-lines.ts), as read_tsx or write_tsx_nodes last answered, and
 * the text they are for: the code panel uses them only while that text is the one held (docs/decisions/nodes.md TB12). */
export const tsxLines = scoped<{ text: string; lines: TsxLines[] } | null>(null);

/** How long the lines a write changed stay flashed in the code panel. */
export const FLASH_MS = 1200;
/** The lines the last change of the file's text changed, while they are flashed: set as the text taken changes (the
 * same file, read or written again), cleared FLASH_MS later unless the text changed again since. */
export const tsxFlash = scoped<{ revision: number; lines: number[] } | null>(null);

/** Reveal a placement when this file has loaded. Switching tabs or a failed read cancels the request. */
export function whenTsxReady(path: string, run: () => void) {
  const state = tsxState();
  if (state.path !== path || state.phase === 'failed') return;
  if (state.tree) return run();
  waiting(here()).onRead = run;
}

const waiting = perScope(() => ({
  failures: new Map<string, string>(),
  onRead: undefined as (() => void) | undefined,
  edits: new Map<string, ((written: boolean) => void)[]>(),
  /** the edits not answered yet, of every file */
  pending: new Set<Promise<boolean>>(),
}));

/** One event into the machine, and what it answers sent. */
export function tsxEvent(e: TsxEvent, s: Win = here()) {
  s.run(() => {
    const before = tsxState();
    const [after, out] = step(before, e);
    const w = waiting(s);
    const files = [before, ...(before.draining ?? [])];
    if (e.type === 'edit' && before.origin && before.phase === 'ready') w.failures.delete(before.origin);
    if (e.type === 'abandon') {
      if (!e.path) w.failures.clear();
      else if (e.origin) w.failures.delete(e.origin);
      for (const file of files) {
        const id = file.origin;
        if (id && abandoned(file, e)) {
          w.edits.get(id)?.forEach((done) => done(false));
          w.edits.delete(id);
        }
      }
    }
    if (e.type === 'written' || e.type === 'refused' || e.type === 'unread') {
      const owner = files.find((x) => x.flight?.n === e.n);
      const id = owner?.origin;
      const edits = id && w.edits.get(id);
      if (id && edits) {
        if (e.type !== 'written') w.failures.set(id, e.why);
        edits.splice(0, e.type === 'unread' ? edits.length : 1).forEach((done) => done(e.type === 'written'));
        if (!edits.length) w.edits.delete(id);
      }
    }
    const failure = after.origin && w.failures.get(after.origin);
    tsxState.set(failure && !after.refused ? { ...after, refused: failure } : after);
    if (!s.closed && after.revision !== before.revision) {
      flash(before, after);
      if (e.type === 'written' && after.path) {
        void loadRows(after.path, () => !s.closed && tsxState().path === after.path && tsxState().origin === after.origin, s);
      }
    }
    if (before.path !== after.path && e.type !== 'rename') tsxLines.set(null);
    if (before.path !== after.path || after.phase === 'failed') w.onRead = undefined;
    if (!s.closed && after.tree && w.onRead) {
      const run = w.onRead;
      w.onRead = undefined;
      run();
    }
    for (const o of out) send(o, s);
  });
}

function flash(before: TsxState, after: TsxState) {
  const lines = flashFor(before, after);
  if (!lines) return tsxFlash.set(null);
  const revision = after.revision;
  tsxFlash.set({ revision, lines });
  const s = here();
  setTimeout(() => s.run(() => tsxFlash()?.revision === revision && tsxFlash.set(null)), FLASH_MS);
}

// A listing or pin can constrain a read, but only the file's own reply can authorize edits.
export const readIdentity: {
  markPins?: (path: string, since: string | null) => void;
  unverified?: (path: string, since: string | null) => void;
  blocked?: () => boolean;
  confirm?: (path: string, origin: string) => void;
} = {};
const unavailable = () => tr('error.tsx_identity') || 'Cannot confirm the composition. Update Studio and the Host, then reopen it.';

export function editOrigin(path: string, s: Win = here()) {
  const state = tsxState.of(s)();
  if (state.path === path && state.phase === 'ready' && state.origin) return state.origin;
  s.run(() => tellError(unavailable()));
  return undefined;
}

function send(o: TsxSend, s: Win) {
  const state = tsxState.of(s)();
  const origin = [state, ...(state.draining ?? [])].find((x) => x.flight?.n === o.n)?.origin;
  const guard = origin ? { ifOrigin: origin } : {};
  const why = (err: unknown) => {
    const code = err instanceof Error && 'code' in err ? err.code : undefined;
    const message = code === 'timeline/changed' ? tr('error.timeline_changed') : code === 'tsx/identity' ? unavailable() : undefined;
    if (message && !s.closed) s.run(() => tellError(message, err));
    return message || (err instanceof Error ? err.message : String(err));
  };
  if (o.type === 'read')
    void op<{ origin?: string; tree: TsxTree; text: string; lines: TsxLines[]; places?: GraphFile | null }>('read_tsx', { ...guard, path: o.path }, s).then(
      (r) =>
        s.run(() => {
          if (tsxState().flight?.n !== o.n) return;
          const confirmed = r.origin;
          if (readIdentity.blocked?.() || typeof confirmed !== 'string' || !confirmed.trim() || (origin !== undefined && origin !== confirmed)) {
            const message = unavailable();
            if (!s.closed) {
              tellError(message);
              if (!origin && !readIdentity.blocked?.()) {
                // A legacy listing can reuse a name without ever showing it missing.
                // Remember where to start following removals, never as authority to edit.
                readIdentity.unverified?.(o.path, null);
                readIdentity.markPins?.(o.path, null);
                void rpc('history', { limit: 1 }, s).then(
                  (page) => {
                    if (!s.closed)
                      s.run(() => {
                        if (tsxState().lastRead !== o.n) return;
                        readIdentity.unverified?.(o.path, page[0]?.id ?? '');
                        readIdentity.markPins?.(o.path, page[0]?.id ?? '');
                      });
                  },
                  () => {},
                );
              }
            }
            return tsxEvent({ type: 'unread', n: o.n, why: message }, s);
          }
          tsxLines.set({ text: r.text, lines: r.lines });
          readIdentity.confirm?.(o.path, confirmed);
          tsxEvent({ type: 'read', n: o.n, origin: confirmed, tree: r.tree, text: r.text, places: r.places ?? null }, s);
        }),
      (err) => tsxEvent({ type: 'unread', n: o.n, why: why(err) }, s),
    );
  else {
    if (!origin) return tsxEvent({ type: 'refused', n: o.n, why: unavailable() }, s);
    const written =
      'parent' in o.edit
        ? op('set_parent', { ...guard, composition: o.path.slice('compositions/'.length, -4), ...o.edit.parent }, s).then(() =>
            op<{ origin?: string; tree: TsxTree; text: string; lines: TsxLines[]; places?: GraphFile | null }>('read_tsx', { ...guard, path: o.path }, s).then(
              (r) => {
                if (r.origin !== origin) throw Object.assign(new Error(unavailable()), { code: 'tsx/identity' });
                return r;
              },
            ),
          )
        : 'take' in o.edit
          ? rpc('apply_take', { ...guard, path: o.path, ...o.edit }, s)
          : op<{ tree: TsxTree; text: string; lines: TsxLines[]; places?: GraphFile | null }>(
              'link' in o.edit
                ? 'link_value'
                : 'bake' in o.edit
                  ? 'bake_control'
                  : 'bakeExpression' in o.edit
                    ? 'bake_expression'
                    : 'convert' in o.edit
                      ? 'convert_text'
                      : 'consoleTake' in o.edit
                        ? 'apply_tool_console'
                        : 'gesture' in o.edit
                          ? 'apply_tool_gesture'
                          : 'sets' in o.edit
                            ? 'set_tsx_attrs'
                            : 'set' in o.edit
                              ? 'set_tsx_attr'
                              : 'write_tsx_nodes',
              'link' in o.edit
                ? { ...guard, composition: o.path.slice('compositions/'.length, -4), ...o.edit.link }
                : 'bake' in o.edit
                  ? { ...guard, path: o.path, ...o.edit.bake }
                  : 'bakeExpression' in o.edit
                    ? { ...guard, path: o.path, ...o.edit.bakeExpression }
                    : 'convert' in o.edit
                      ? { ...guard, path: o.path, ...o.edit.convert }
                      : 'consoleTake' in o.edit
                        ? { ...guard, path: o.path, ...o.edit.consoleTake }
                        : 'gesture' in o.edit
                          ? { ...guard, path: o.path, ...o.edit.gesture }
                          : 'sets' in o.edit
                            ? { ...guard, path: o.path, sets: o.edit.sets }
                            : 'set' in o.edit
                              ? { ...guard, path: o.path, ...o.edit.set }
                              : { ...guard, path: o.path, ...o.edit },
              s,
            );
    void written.then(
      (r) => (
        s.run(() => {
          if (tsxState().flight?.n === o.n) tsxLines.set({ text: r.text, lines: r.lines });
        }),
        tsxEvent({ type: 'written', n: o.n, tree: r.tree, text: r.text, places: r.places }, s)
      ),
      (err) => tsxEvent({ type: 'refused', n: o.n, why: why(err) }, s),
    );
  }
}

/** An edit of a layer's nodes, or an attribute of an element (set_tsx_attr: a layer's parent or matte), in the file open
 * in front: true once it is written, false once refused (the tab column says why). A slider let go hands this to the
 * preview's untune, so the stage keeps the tuned value until it loads the written one. */
export function editTsx(edit: TsxEdit, s: Win = here()): Promise<boolean> {
  if (s.closed) return Promise.resolve(false);
  const release = retainForSave(s);
  const answered = new Promise<boolean>((done) => {
    const state = tsxState.of(s)();
    if (!state.path || state.phase !== 'ready') done(false);
    else if (!state.origin) {
      s.run(() => tellError(unavailable()));
      return done(false);
    } else {
      const edits = waiting(s).edits;
      const id = state.origin;
      const queue = edits.get(id) ?? [];
      queue.push(done);
      edits.set(id, queue);
    }
    tsxEvent({ type: 'edit', edit }, s);
  }).then(
    (written) => {
      release(written);
      return written;
    },
    (error) => {
      release(false);
      throw error;
    },
  );
  const { pending } = waiting(s);
  pending.add(answered);
  const settled = () => void pending.delete(answered);
  answered.then(settled, settled);
  return answered;
}

/** Once every edit made so far is answered, in whichever file: the project's files then hold them, for an operation
 * that reads those. Going to another project answers them all at once: ask stillInProject after this. */
export const editsAnswered = (s: Win = here()): Promise<unknown> => Promise.allSettled(waiting(s).pending);

/** Boxes put where they were let go, and a frame drawn, moved, resized, renamed or deleted, in the graph view of the
 * file open in front (layer null: the composition's own graph): place_nodes writes graph.json alone (no frame changes), in one write, and its answer is the places
 * now. True once written, false when refused or no file is open. */
export function placeTsx(
  layer: string | null,
  change: { at?: Record<string, { x: number; y: number }>; frame?: FrameEdit | FrameEdit[] },
  s: Win = here(),
): Promise<boolean> {
  const { path } = s.run(tsxState);
  const origin = path && editOrigin(path, s);
  if (!path || !origin) return Promise.resolve(false);
  return op<{ path: string; places: GraphFile }>('place_nodes', { path, layer, ...change, ifOrigin: origin }, s).then(
    (r) => {
      if (!s.closed && tsxState.of(s)().origin === origin) tsxEvent({ type: 'placed', path: r.path, places: r.places }, s);
      return true;
    },
    () => false,
  );
}
