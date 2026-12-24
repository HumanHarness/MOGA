// Edits worked out on the version the timeline's rows were read at (`base`, docs/decisions/timeline.md §6): refused when
// another device, an agent or an undo changed what they change since. The rows are read again only after a write came
// back, so an edit made right after another (an element dragged twice, a drag then a split) is still worked out on the
// version before this window's own first one: it waits for that write and names it (`own`), and the operations that read
// `own` refuse it only for a change made otherwise. An undo waits in the same line, or it would overtake the ones waiting.
// Checked by formal/own-writes, and walked at random in test/own-writes-monkey.test.ts.
import { base, rpc, rpcAt, stillInProject } from '../api';
import { here, perScope, retainForSave, type Win } from '../scope';
import { errorCode } from '../../core/error-code.ts';
import type { RpcInput, RpcResults } from '../../core/operation-rpc.ts';

/** The operations that take `base`. Those below read `own`: what they change is named by element. A keyframe is named by
 * its time, which an own move changed. A clip's move is by an amount from where the rows had it, so it names as its own
 * only the moves of that clip it goes on from (held-timing.ts aheadOf, #2457). */
type Based =
  | 'transform_elements'
  | 'trim_elements'
  | 'move_elements'
  | 'slip_elements'
  | 'split_element'
  | 'delete_elements'
  | 'move_keyframes'
  | 'ease_keyframes'
  | 'delete_keyframes'
  | 'paste_keyframes';
const READS_OWN: readonly Based[] = ['transform_elements', 'split_element', 'delete_elements'];

/** Commits are kept for as long as rows read before them may still be shown: a few edits. */
const KEPT = 50;
const mine = perScope(() => ({ going: null as Promise<unknown> | null, own: [] as string[] }));

/** Writes an edit, once this window's earlier ones were answered (at once when none is on its way). */
export function writeOnRows<N extends Based>(name: N, input: RpcInput<N> & object, w: Win = here()): Promise<RpcResults[N]> {
  const m = mine(w);
  const at = base.of(w)();
  const current = stillInProject(w);
  const send = async (): Promise<RpcResults[N]> => {
    const own = READS_OWN.includes(name) && 'base' in input && input.base && m.own.length ? { own: [...m.own] } : {};
    const edit = { ...input, ...own };
    // the window went to another project while this waited: it is still this one's edit
    const r = current() ? await rpc<N>(name, edit, w) : await rpcAt(at, name, edit);
    const version = (r as { version?: string } | null)?.version;
    if (version) m.own = [...m.own, version].slice(-KEPT);
    return r;
  };
  return inOrder(send, w);
}

/** Whether an undo or redo was refused because the history has no step that way. */
export function nothingToStep(e: unknown): boolean {
  const code = errorCode(e)?.code;
  return code === 'history/nothing_to_undo' || code === 'history/nothing_to_redo';
}

/** Undoes or redoes the project's last change, once this window's edits before it were answered. */
export const stepHistory = (name: 'undo' | 'redo', w: Win = here()) => {
  const at = base.of(w)();
  const current = stillInProject(w);
  return inOrder(() => (current() ? rpc(name, {}, w) : rpcAt(at, name, {})), w);
};

/** Runs `send` once what this window sent before it was answered. A window closed meanwhile is kept until it was sent. */
function inOrder<T>(send: () => Promise<T>, w: Win): Promise<T> {
  const m = mine(w);
  const sent = m.going ? keepWindow(m.going.then(send), w) : send();
  const going: Promise<unknown> = sent
    .catch(() => undefined)
    .then(() => {
      if (m.going === going) m.going = null;
    });
  m.going = going;
  return sent;
}

/** Holds the window's closing for an edit that is not yet on its way. An undo or redo with nothing to step to lost no
 * edit; any other failure is one the person is told of before the window goes. */
function keepWindow<T>(waiting: Promise<T>, w: Win): Promise<T> {
  if (w.closed) return waiting;
  const release = retainForSave(w);
  void waiting.then(
    () => release(true),
    (e: unknown) => release(nothingToStep(e)),
  );
  return waiting;
}
