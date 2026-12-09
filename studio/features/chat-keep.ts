// A conversation read again (each poll of a turn being followed, a change from another device, the turn's end) comes as
// new objects even where nothing changed. The conversation's list keeps a message's row by its id and redraws only what
// in it changed, so a message that is the same as before keeps the object it had, and nothing of it is drawn again.
import type { Chat, Message } from '../api';

/** `next`, with each message that equals the one of the same id in `prev` replaced by that one (the very object). */
export function keepMessages(prev: Chat | null | undefined, next: Chat): Chat {
  if (!prev || prev.id !== next.id) return next;
  const before = new Map<string, Message>(prev.messages.map((m) => [m.id, m]));
  let kept = 0;
  const messages = next.messages.map((m) => {
    const old = before.get(m.id);
    if (!old || (old !== m && JSON.stringify(old) !== JSON.stringify(m))) return m;
    kept++;
    return old;
  });
  const same = kept === messages.length && messages.length === prev.messages.length && messages.every((m, i) => m === prev.messages[i]);
  return { ...next, messages: same ? prev.messages : messages };
}
