// Edits worked out on the version the timeline's rows were read at (`base`, docs/decisions/timeline.md §6): refused when
// another device, an agent or an undo changed what they change since. The rows are read again only after a write came
// back, so an edit made right after another (an element dragged twice, a drag then a split) is still worked out on the
// version before this window's own first one: it waits for that write and names it (`own`), and only a change this window
// did not make refuses it.
import { base, rpc, rpcAt, stillInProject } from '../api';
import { here, perScope, type Win } from '../scope';
import type { RpcInput, RpcResults } from '../../core/operation-rpc.ts';

/** The operations that take `base`: `own` is read by those that check a TSX composition against it. */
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
const READS_OWN: readonly Based[] = ['transform_elements', 'split_element', 'delete_elements', 'delete_keyframes'];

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
  const sent = m.going ? m.going.then(send) : send();
  const going: Promise<unknown> = sent
    .catch(() => undefined)
    .then(() => {
      if (m.going === going) m.going = null;
    });
  m.going = going;
  return sent;
}
