// A conversation's turn as it grows on the copy running it (docs/decisions/sync.md#chats): its file is held back from
// live sync while the turn runs (ops/live-copy.ts holds), and the turn so far (the person's message and the reply, with
// its thinking and tool calls) goes to the other copies as a passing message, at most once a second, the last write of
// a second always going. The room passes it on and keeps none of it, so a turn that writes nothing for a while (a long
// tool) goes again every TURN_BEAT_MS, and as this copy joins again: the others show it as running only while they hear
// it (LiveAsks), and a copy that joins meanwhile sees it too.
import fs from 'node:fs';

/** How often a running turn is said again while nothing in it changes (ms). */
export const TURN_BEAT_MS = 15_000;

export class TurnStream {
  /** when each chat's turn last went out */ private sent = new Map<string, number>();
  /** each chat's turn waiting for its second to go */ private waiting = new Map<string, ReturnType<typeof setTimeout>>();

  /** each chat's turn running here: when it is said again, and saying it now */
  private beats = new Map<string, { timer: ReturnType<typeof setTimeout>; now: () => void }>();

  /** A chat's file was written (`abs`) while its turn runs here (`held` says whether it still does): goes out within a
   * second. */
  note(rel: string, abs: string, held: () => boolean, send: (chat: string, messages: unknown[]) => void) {
    const chat = /^chats\/([^/]+)\.json$/.exec(rel)?.[1];
    if (chat && held()) this.wrote(chat, abs, held, (messages) => send(chat, messages));
  }
  wrote(chat: string, abs: string, held: () => boolean, send: (messages: unknown[]) => void) {
    if (this.waiting.has(chat)) return;
    const wait = Math.max(0, 1000 - (Date.now() - (this.sent.get(chat) ?? 0)));
    this.waiting.set(
      chat,
      setTimeout(() => {
        this.waiting.delete(chat);
        this.still(chat);
        if (!held()) return;
        this.sent.set(chat, Date.now());
        try {
          const messages = (JSON.parse(fs.readFileSync(abs, 'utf8')) as { messages?: { role?: string; status?: string }[] }).messages ?? [];
          const from = messages.findLastIndex((x) => x.role === 'user');
          const turn = messages.slice(Math.max(0, from));
          if (turn.at(-1)?.role !== 'agent') return;
          send(turn);
          if (turn.at(-1)!.status !== 'running') return;
          const now = () => this.wrote(chat, abs, held, send);
          const timer = setTimeout(now, TURN_BEAT_MS);
          (timer as { unref?: () => void }).unref?.();
          this.beats.set(chat, { timer, now });
        } catch {}
      }, wait),
    );
  }

  private still(chat: string) {
    clearTimeout(this.beats.get(chat)?.timer);
    this.beats.delete(chat);
  }

  /** This copy joined the room again: the others hear the turns running here at once. */
  again() {
    for (const { now } of this.beats.values()) now();
  }

  /** The copy stopped: nothing more goes out. */
  stop() {
    for (const chat of this.beats.keys()) this.still(chat);
    for (const t of this.waiting.values()) clearTimeout(t);
    this.waiting.clear();
  }
}
