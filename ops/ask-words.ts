// What a chat ask sent to another device says to the agent or person whose call it stops (sync.md#chats): why a tool of
// its run may not run, and why chat_send or stop_chat cannot go on with a message whose outcome is unknown.
import { coded } from '../core/error-code.ts';
import type { Landed } from '../core/sync-patch.ts';
import type { Refusal } from './live-asks.ts';

/** Why a tool of a turn running another device's ask may not run, as the agent reads it (its turn stops). */
export const GATE_WORDS: Record<Refusal, string> = {
  access: 'stopped: the person who sent this request may no longer edit this project',
  home: 'stopped: this device may not edit the project now',
  unreached:
    'stopped: the project room could not be reached for 30 s to confirm the request still holds; what was done so far is kept and goes to the room once back',
  gone: 'stopped: this request was withdrawn',
  cancelled: 'stopped: this request was cancelled',
  stale: 'stopped: another device has taken this request over',
  unknown: 'stopped: this request was given up on while it ran',
};
/** What chat_send answers while an earlier message to the chat has an unknown outcome. */
export function unknownOutcome(doubt: { id: string; commits: Landed[] }) {
  return coded(
    'ask/unknown',
    {},
    `an earlier message to this chat (${doubt.id}) may or may not have run: its home device stopped after ${doubt.commits.length} change(s) landed. Read the chat and the project's history (get_chat shows the commits), then send again with confirm: "${doubt.id}" to run it again, or abandon it with stop_chat`,
  );
}
/** Running again or giving up on a message whose outcome is unknown needs the room: this copy is cut off from it. */
export const askOffline = () =>
  coded('ask/offline', {}, 'this device is not connected to the project room now: try again once it is back online (nothing was changed)');
