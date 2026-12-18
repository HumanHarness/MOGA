// A conversation's turn for a message another device sent (sync.md#chats): the message keeps the ask's id, so the
// same request delivered again is answered instead of run twice, and before each tool the room is asked whether the
// ask still holds (live-sync.ts turnGates, live-asks.ts gate); a refusal stops the turn.
import crypto from 'node:crypto';
import { log } from '../core/log.ts';
import { turnGates } from '../ops/live-sync.ts';
import type { Gate } from './turn.ts';

/** What the person said (chat.ts send); message: the id it keeps (another device's ask: its id), else a new one. */
type Said = { text: string; message?: string; refs?: unknown[]; quotes?: unknown[]; skill?: string; from?: string; reports?: unknown[] };
type Kept = { id: string; role: 'user' | 'agent'; text: string; at: string };

/** The person's message as a turn gets it (chat.ts Message). */
export function userMessage<S extends Said>(i: S): Kept & Partial<Pick<S, 'refs' | 'quotes' | 'skill' | 'from' | 'reports'>> {
  const { text, refs, quotes, skill, from, reports } = i;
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
  return m;
}

/** The answer a conversation already has to this message, sent again (a home device that ran it, then crashed before
 * saying so): its reply, or the message itself while that is still coming. None when the conversation has not got it. */
export function answered<M extends Kept>(messages: M[], chat: string, id: string | undefined): M | undefined {
  const at = id ? messages.findIndex((m) => m.id === id) : -1;
  if (at < 0) return undefined;
  log('info', 'agent.turn_again', { chat, data: { message: id } });
  return messages.slice(at + 1).find((m) => m.role === 'agent') ?? messages[at];
}

/** The gate of a turn in this chat when it runs another device's ask: a refusal is logged and stops the turn. */
export function askGate(dir: string, scope: { chat: string; turn: string }, stop: () => void): { gate?: Gate } {
  const gate = turnGates.of(dir, scope.chat);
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
