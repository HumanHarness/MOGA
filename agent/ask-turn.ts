// A conversation's turn for a message another device sent (sync.md#chats): the message keeps the ask's id, so the
// same request delivered again is answered instead of run twice, and before each tool the room is asked whether the
// ask still holds (live-sync.ts turnGates, live-asks.ts gate); a refusal stops the turn.
import crypto from 'node:crypto';
import { log } from '../core/log.ts';
import { turnGates } from '../ops/live-sync.ts';
import type { Gate } from './turn.ts';

/** What the person said (chat.ts send); message: the id it keeps (another device's ask: its id), else a new one. later:
 * it waited while a turn ran, and now has a turn of its own (chat.ts). */
type Said = { text: string; message?: string; later?: string; refs?: unknown[]; quotes?: unknown[]; skill?: string; from?: string; reports?: unknown[] };
type Kept = { id: string; role: 'user' | 'agent'; text: string; at: string };

/** The person's message as a turn gets it (chat.ts Message). messages: the conversation it joins, where a message of
 * the same id a stopped process left unanswered is retired (answered said none). */
export function userMessage<S extends Said>(
  i: S,
  messages: (Kept & { status?: string; later?: string; error?: string })[] = [],
): Kept & { early?: true } & Partial<Pick<S, 'refs' | 'quotes' | 'skill' | 'from' | 'reports'>> {
  const { text, refs, quotes, skill, from, reports } = i;
  if (i.message) retire(messages, i.message);
  const id = i.message ?? 'm' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const m: Kept & Partial<Pick<S, 'refs' | 'quotes' | 'skill' | 'from' | 'reports'>> = {
    id,
    role: 'user',
    text,
    at: new Date().toISOString(),
    refs,
    quotes,
    skill,
    from,
    reports,
  };
  // nothing said of a kind is left out, as an empty list
  for (const k of ['refs', 'quotes', 'skill', 'from', 'reports'] as const) if (!m[k]?.length) delete m[k];
  return i.later ? { ...m, early: true } : m;
}

/** The answer a conversation already has to this message, sent again (a home device that ran it, then crashed before
 * saying so): its finished reply, or the message itself while this process still has it waiting or running (here: a turn
 * of this chat runs in this process: holding, a turn runs and holds messages; running, whether this process's turn
 * writes that reply). None when the conversation has not got it, or has it only as a process that
 * stopped left it (its reply still running or failed, or never started): that message runs again (stale). */
export function answered<M extends Kept & { status?: string; later?: string }>(
  messages: M[],
  chat: string,
  id: string | undefined,
  holding: boolean,
  running: (reply: string) => boolean,
): M | undefined {
  const at = id ? messages.findIndex((m) => m.id === id && m.role === 'user') : -1;
  if (at < 0) return undefined;
  const m = messages[at]!;
  const next = messages.slice(at + 1).find((x) => x.role === 'user' || x.role === 'agent');
  const reply = next?.role === 'agent' ? next : undefined;
  const waits = holding && (m.later === 'queued' || m.later === 'pending');
  const again = reply?.status === 'done' || (reply && running(reply.id)) ? reply : waits ? m : undefined;
  if (again) log('info', 'agent.turn_again', { chat, data: { message: id } });
  return again;
}

/** A message a stopped process left unanswered (answered: none) runs again under its id: the old one keeps its words
 * under another id, and its reply, if it was still running, says it stopped. */
export function retire<M extends Kept & { status?: string; later?: string; error?: string }>(messages: M[], id: string) {
  const at = messages.findIndex((m) => m.id === id && m.role === 'user');
  if (at < 0) return;
  let n = 1;
  while (messages.some((m) => m.id === `${id}-was${n}`)) n++;
  const m = messages[at]!;
  m.id = `${id}-was${n}`;
  delete m.later;
  const reply = messages[at + 1];
  if (reply?.role === 'agent' && reply.status === 'running') {
    reply.status = 'error';
    reply.error = 'this device stopped before the turn finished; it runs again below';
  }
}

/** Resolves once this message's turn has ended: a message queued behind a running turn waits for its own (another
 * device's ask, sync.md#chats: its done goes after that turn, never when it was only queued). A message neither in the
 * conversation nor moving to its own turn (withdrawn, or its turn failed to start) ends the wait. chat: the
 * conversation as it is now; turn: its running turn; moving: the message is out of the conversation on its way to a
 * turn of its own (Chats.moving), for as long as that takes (the project's lock may hold it). */
export async function turnEnded(
  chat: () => { messages: { id: string; role: string; status?: string }[] },
  turn: () => Promise<unknown> | undefined,
  message: string,
  moving: (message: string) => boolean,
) {
  for (;;) {
    const ms = chat().messages;
    const at = ms.findIndex((m) => m.id === message && m.role === 'user');
    const reply = at < 0 ? undefined : ms.slice(at + 1).find((m) => m.role === 'user' || m.role === 'agent');
    if (reply?.role === 'agent' && reply.status !== 'running') return;
    if (at < 0 && !moving(message)) return;
    const t = turn();
    if (t && at >= 0) await t.catch(() => {});
    else await new Promise((r) => setTimeout(r, 20));
  }
}

/** How the app runs another device's ask in a chat whose home is here (cli/moga.ts asks.run): chat_send, the message
 * keeping the ask's id and queued behind a turn running in the chat, then waiting for that message's own turn to end,
 * so the ask's done goes after it (turnEnded). */
export async function runAsk(
  dir: string,
  send: (input: Record<string, unknown>) => Promise<unknown>,
  chat: () => { messages: { id: string; role: string; status?: string }[] },
  input: Record<string, unknown>,
  id: string | undefined,
  moving: (message: string) => boolean,
) {
  await send({ ...input, queue: true, ...(id ? { message: id } : {}) });
  if (id) {
    await turnEnded(chat, () => undefined, id, moving);
    await turnGates.toolsEnded(dir, id);
  }
}

/** The gate of a turn in this chat when it runs another device's ask (message: the person's message the turn answers,
 * the ask's id when it is the ask's): a refusal is logged and stops the turn. Any other turn has none. */
export function askGate(dir: string, scope: { chat: string; turn: string }, message: string, stop: () => void): { gate?: Gate } {
  const gate = turnGates.of(dir, scope.chat, message);
  if (!gate) return {};
  return {
    gate: async (tool) => {
      const why = await gate(tool);
      if (why) {
        log('warn', 'agent.gate', { ...scope, ok: false, data: { tool, why } });
        stop();
      }
      return why;
    },
  };
}
