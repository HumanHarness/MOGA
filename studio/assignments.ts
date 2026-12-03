// Following an orchestrator (store.ts follow): its assignments report back on their own, so while it is open the list
// keeps them current and it is followed while any of them works.
import { op, working, type Chat, type ChatSummary } from './api';
export { working };
import type { Win } from './scope';

/** Puts an orchestrator's assignments, as they are now, in the chat list; whether any of them is still working. */
export async function assignmentsWorking(c: Chat, w: Win, chats: { (): ChatSummary[]; set(v: ChatSummary[]): void }): Promise<boolean> {
  if (!c.orchestrator) return false;
  const kids = (await op<ChatSummary[]>('list_chats', {}, w)).filter((x) => x.parent === c.id);
  if (kids.length) w.run(() => chats.set([...chats().filter((x) => x.parent !== c.id), ...kids]));
  return kids.some((x) => x.status === 'running');
}

/** Whether a followed chat is looked at again: while it or its assignments work, and for an orchestrator a few quiet
 * looks more, since its reports start a moment after its last assignment ends. */
export function lookAgain() {
  let quiet = 0;
  return (c: Chat, busy: boolean) => {
    quiet = busy ? 0 : quiet + 1;
    return busy || (!!c.orchestrator && quiet < 5);
  };
}
