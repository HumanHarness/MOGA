// One LiveSync's cross-device chat queue. Room order, the home device and
// the lifetime of this copy determine which asks this process can run.
import crypto from 'node:crypto';
import type { Ask, Device, FromRoom, ToRoom } from '../core/sync-patch.ts';
import type { LiveSyncOptions } from './live-options.ts';

/** A chat message as live sync shows it before the home device's turn is in the conversation. */
export type Shown = { id: string; role: 'user' | 'agent'; text: string; at: string; status?: 'running' | 'error'; later?: 'queued'; [k: string]: unknown };

type AskLink = {
  send: (message: ToRoom) => void;
  live: () => boolean;
  pending: (file: string) => boolean;
  finished: (done: () => void) => void;
};

export class LiveAsks {
  private o: LiveSyncOptions;
  private link: AskLink;
  constructor(o: LiveSyncOptions, link: AskLink) {
    this.o = o;
    this.link = link;
  }
  /** Asks waiting for their home device, every copy's (and whether it is online); this copy's not yet sent. */
  private asks = new Map<string, { ask: Ask; online: boolean }>();
  private outbox = new Map<string, Ask>();
  /** A transport failure can strand an ask on either side of acceptance. */
  private awaiting = new Map<string, Ask>();
  private sentHere = new Set<string>();
  private pendingDone = new Set<string>();
  /** Asks this copy runs, as their chat's home, one after another. */
  private running?: { ask: Ask; complete: boolean };
  /** A replay can need another done, never another run on this copy. */
  private finished = new Set<string>();
  /** Each chat's turn as it grows on the copy running it, heard from the room. */
  private streams = new Map<string, unknown>();

  /** Sends a message to a chat whose home is another device (sync.md#chats): the room keeps it until that device ran
   * it. Answers it. */
  ask(chat: string, home: Device, input: Record<string, unknown>): Ask {
    const ask: Ask = { id: `ask-${crypto.randomUUID()}`, chat, home, input, at: new Date().toISOString() };
    this.sentHere.add(ask.id);
    this.asks.set(ask.id, { ask, online: this.link.live() });
    if (this.link.live()) this.dispatch(ask);
    else this.outbox.set(ask.id, ask);
    return ask;
  }

  private dispatch(ask: Ask) {
    this.awaiting.set(ask.id, ask);
    this.link.send({ t: 'ask', ask });
  }

  /** Takes back this copy's asks to a chat still waiting for its home device: answers their words, oldest first. */
  takeBack(chat: string): string[] {
    const mine = [...this.asks.values()]
      .filter((x) => x.ask.chat === chat && !x.online && this.sentHere.has(x.ask.id))
      .sort((a, b) => (a.ask.at < b.ask.at ? -1 : 1));
    for (const { ask } of mine) {
      this.asks.delete(ask.id);
      this.sentHere.delete(ask.id);
      this.finished.add(ask.id);
      // one the room never had needs no word; one it has is taken back now, or once this copy is back
      if (this.outbox.delete(ask.id)) continue;
      this.pendingDone.add(ask.id);
      if (this.link.live()) this.link.send({ t: 'done', id: ask.id });
    }
    return mine.map((x) => String(x.ask.input.text ?? ''));
  }

  /** A chat as this copy shows it: with the asks to it still waiting for their home device, and the turn running on
   * another copy as it grows (until the turn, sent whole, is in the conversation). */
  show<C extends { id: string; messages: Shown[] }>(c: C): C {
    const waiting = [...this.asks.values()].filter((x) => x.ask.chat === c.id).sort((a, b) => (a.ask.at < b.ask.at ? -1 : 1));
    // the turn running on another copy, what of it is not in the conversation yet: the person's message, the reply
    const live = ((this.streams.get(c.id) as Shown[] | undefined) ?? []).filter((m) => !c.messages.some((x) => x.id === m.id));
    const replying = live.some((m) => m.role === 'agent');
    const unknown = [...this.awaiting.values()].filter((a) => a.chat === c.id && !this.asks.has(a.id));
    if (!waiting.length && !live.length && !unknown.length) return c;
    const messages = [...c.messages];
    for (const ask of unknown) {
      messages.push({ id: ask.id, role: 'user', text: String(ask.input.text ?? ''), at: ask.at });
      messages.push({
        id: ask.id + '-reply',
        role: 'agent',
        text: '',
        at: ask.at,
        status: 'error',
        error: '连接中断，无法确认这条消息是否已执行。请先检查对话和工程，再决定是否重发。',
      });
    }
    // the ask that turn runs is its message now: shown once
    for (const { ask } of live.some((m) => m.role === 'user') ? waiting.slice(1) : waiting)
      messages.push({
        id: ask.id,
        role: 'user',
        text: String(ask.input.text ?? ''),
        at: ask.at,
        later: 'queued',
        ...(ask.input.refs ? { refs: ask.input.refs } : {}),
      });
    // the turn goes before the asks still waiting behind it
    if (replying) messages.splice(c.messages.length, 0, ...live.map((m) => (m.role === 'agent' ? { ...m, status: 'running' as const } : m)));
    else if (waiting.length) {
      const first = waiting[0]!;
      messages.push({
        id: `${first.ask.id}-reply`,
        role: 'agent',
        text: first.online ? '' : `${first.ask.home.name}：电脑离线，上线后执行`,
        at: first.ask.at,
        status: 'running',
      });
    }
    return { ...c, messages };
  }

  receive(m: Extract<FromRoom, { t: 'ask' | 'done' | 'turn' }>) {
    if (m.t === 'ask') {
      this.awaiting.delete(m.ask.id);
      if (this.finished.has(m.ask.id)) {
        if (this.link.live()) this.link.send({ t: 'done', id: m.ask.id });
        else this.pendingDone.add(m.ask.id);
        return;
      }
      this.asks.set(m.ask.id, { ask: m.ask, online: m.online });
      this.o.onChat?.(m.ask.chat);
      return;
    }
    if (m.t === 'done') {
      this.awaiting.delete(m.id);
      this.pendingDone.delete(m.id);
      const ask = this.asks.get(m.id)?.ask;
      if (this.sentHere.delete(m.id) || (ask && ask.home.id === this.o.device?.id)) this.finished.add(m.id);
      const chat = ask?.chat;
      this.asks.delete(m.id);
      if (chat && ![...this.asks.values()].some((x) => x.ask.chat === chat)) this.streams.delete(chat);
      if (chat) this.o.onChat?.(chat);
      return;
    }
    if (m.t === 'turn') {
      if (Array.isArray(m.messages)) {
        this.streams.set(m.chat, m.messages);
        for (const x of this.asks.values()) if (x.ask.chat === m.chat) x.online = true;
      }
      this.o.onChat?.(m.chat);
      return;
    }
  }

  joined() {
    // Hello replays the room's outstanding asks next. Discard stale queue entries.
    // Once sent, a request may already have had side effects even if its echo was lost.
    const chats = new Set([...this.asks.values()].map((x) => x.ask.chat));
    for (const id of this.asks.keys()) if (!this.outbox.has(id)) this.asks.delete(id);
    this.streams.clear();
    this.flush();
    for (const chat of chats) this.o.onChat?.(chat);
  }

  flush() {
    if (!this.link.live()) return;
    for (const id of this.pendingDone) this.link.send({ t: 'done', id });
    for (const ask of this.outbox.values()) {
      this.asks.set(ask.id, { ask, online: true });
      this.dispatch(ask);
      this.outbox.delete(ask.id);
    }
  }

  /** Consult the current queue after each delivery. An ask taken back during an
   * earlier turn must never start. Complete only after the room has the chat. */
  advance() {
    if (!this.link.live() || !this.o.device || !this.o.run) return;
    if (this.running) {
      const { ask, complete } = this.running;
      const file = `chats/${ask.chat}.json`;
      if (!complete || this.link.pending(file)) return;
      this.running = undefined;
      if (!this.finished.has(ask.id)) {
        this.finished.add(ask.id);
        this.link.send({ t: 'done', id: ask.id });
      }
    }
    for (const { ask } of this.asks.values()) {
      if (ask.home.id !== this.o.device.id || this.finished.has(ask.id)) continue;
      const run = { ask, complete: false };
      this.running = run;
      void this.runAsk(run);
      return;
    }
  }

  private async runAsk(run: { ask: Ask; complete: boolean }) {
    try {
      await this.o.run!(run.ask.chat, run.ask.input);
    } catch {}
    this.link.finished(() => {
      run.complete = true;
    });
  }
}
