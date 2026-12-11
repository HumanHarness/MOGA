// Compile-only tests run by pnpm typecheck: the chat interaction batch's inputs and results (core/chat-turn-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// what a window says about itself and an assignment's state stay what ops/presence.ts and agent/assignments.ts answer
type OpsParticipant = import('../ops/presence.ts').Participant;
const sameState: Same<import('../core/chat-turn-rpc.ts').PresenceState, import('../ops/presence.ts').PresenceState> = true;
const sameAssignment: Same<import('../core/chat-turn-rpc.ts').AssignmentState['status'], import('../agent/assignments.ts').AssignmentStatus> = true;
const participantFits: OpsParticipant extends import('../core/chat-turn-rpc.ts').Participant ? true : false = true;
void [sameState, sameAssignment, participantFits];

async function chatTurns(base: string) {
  // @ts-expect-error a message names its conversation
  void requestOperation(base, 'chat_send', { text: 'hi' });
  // @ts-expect-error a quote is a message, a moment, an example or a note
  void requestOperation(base, 'chat_send', { chat: 'c1', text: 'hi', quotes: [{ kind: 'frame' }] });
  // @ts-expect-error an answer says whether it allows
  void requestOperation(base, 'answer_agent', { chat: 'c1', ask: 'a1' });
  // @ts-expect-error withdraw_message names the message
  void requestOperation(base, 'withdraw_message', { chat: 'c1' });
  // @ts-expect-error reopen is a boolean
  void requestOperation(base, 'resolve_assignment', { chat: 'c1', reopen: 'yes' });
  // @ts-expect-error ids are a list
  void requestOperation(base, 'mark_read', { ids: 'n1' });
  // @ts-expect-error a window is here, looking or editing
  void requestOperation(base, 'presence_set', { id: 'w1', state: 'away' });
  const sent = await (await requestOperation(base, 'chat_send', { chat: 'c1', text: 'hi', queue: true })).json();
  if (sent.ok && 'reply' in sent.result) void sent.result.reply.later;
  else if (sent.ok && 'waiting' in sent.result) void sent.result.home.trim();
  // @ts-expect-error a message sent may wait for the home device, with no reply yet
  if (sent.ok) void sent.result.reply;
  const usage = await (await requestOperation(base, 'chat_context', { engine: 'deepseek' })).json();
  if (usage.ok) usage.result.parts.map((p) => p.source satisfies string);
  const resolved = await (await requestOperation(base, 'resolve_assignment', { chat: 'c1' })).json();
  if (resolved.ok) void (resolved.result.status satisfies 'working' | 'idle' | 'error' | 'resolved');
  const marked = await (await requestOperation(base, 'mark_read', { all: true })).json();
  if (marked.ok) void marked.result.marked.toFixed();
  const here = await (await requestOperation(base, 'presence_set', { id: 'w1' })).json();
  if (here.ok) here.result.map((p) => p.state satisfies 'here' | 'looking' | 'editing' | 'away');
}
void chatTurns;
