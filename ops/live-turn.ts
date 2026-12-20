// A conversation's turn as it grows on the copy running it (docs/decisions/sync.md#chats): its file is held back from
// live sync while the turn runs (ops/live-copy.ts holds), and the turn so far (the person's message and the reply, with
// its thinking and tool calls) goes to the other copies as a passing message, at most once a second, the last write of
// a second always going. The room passes it on and keeps none of it.
import fs from 'node:fs';

export class TurnStream {
  /** when each chat's turn last went out */ private sent = new Map<string, number>();
  /** each chat's turn waiting for its second to go */ private waiting = new Map<string, ReturnType<typeof setTimeout>>();

  /** A chat's file was written (`abs`) while its turn runs here (`held` says whether it still does): goes out within a
   * second. */
  note(rel: string, abs: string, holds: ((rel: string) => boolean) | undefined, send: (chat: string, messages: unknown[]) => void) {
    const chat = /^chats\/([^/]+)\.json$/.exec(rel)?.[1];
    const held = () => !!holds?.(rel);
    if (chat && held()) this.wrote(chat, abs, held, (messages) => send(chat, messages));
  }
  wrote(chat: string, abs: string, held: () => boolean, send: (messages: unknown[]) => void) {
    if (this.waiting.has(chat)) return;
    const wait = Math.max(0, 1000 - (Date.now() - (this.sent.get(chat) ?? 0)));
    this.waiting.set(
      chat,
      setTimeout(() => {
        this.waiting.delete(chat);
        if (!held()) return;
        this.sent.set(chat, Date.now());
        try {
          const messages = (JSON.parse(fs.readFileSync(abs, 'utf8')) as { messages?: { role?: string }[] }).messages ?? [];
          const from = messages.findLastIndex((x) => x.role === 'user');
          const turn = messages.slice(Math.max(0, from));
          if (turn.at(-1)?.role === 'agent') send(turn);
        } catch {}
      }, wait),
    );
  }

  /** The copy stopped: nothing more goes out. */
  stop() {
    for (const t of this.waiting.values()) clearTimeout(t);
    this.waiting.clear();
  }
}
