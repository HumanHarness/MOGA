// Agent requests waiting for their home device. Author and space stay inside the sealed queue.
import type { Ask, FromRoom, ToRoom } from '../core/sync-patch.ts';
import type { Who } from './base.ts';
import type { RoomAccess } from './room-access.ts';

type Out = { to: string; msg: FromRoom };
export interface AskStore {
  access?: RoomAccess;
  waiting?(): Promise<Waiting[]>;
  /** Keeps an ask until its home device ran it (null: done). */
  ask?(id: string, ask: Waiting | null): Promise<void>;
}

export type Waiting = Ask & { requester?: { user: string; space: string; unsent?: true } };

const retry: FromRoom = { t: 'error', code: 'retry', error: 'the room could not verify membership' };

export class RoomAsks {
  private store: AskStore;
  private asks = new Map<string, Waiting>();
  private loaded = false;
  constructor(store: AskStore) {
    this.store = store;
  }
  restore(asks: Waiting[]) {
    for (const a of asks) this.asks.set(a.id, a);
    this.loaded = true;
  }
  /** A notice can wake a sleeping room. Read only the sealed requests in that case. */
  async cancel(space: string, user: string): Promise<Out[]> {
    const waiting = this.loaded ? [...this.asks.values()] : ((await this.store.waiting?.()) ?? []);
    const mine = waiting.filter((a) => a.requester?.space === space && a.requester.user === user);
    if (!mine.length || (await this.store.access?.member(space, user))) return [];
    // A connected home may already have queued this behind another turn.
    return Promise.all(mine.map((ask) => this.forget(ask.id)));
  }

  private async forget(id: string): Promise<Out> {
    await this.store.ask?.(id, null);
    this.asks.delete(id);
    return { to: 'all', msg: { t: 'done', id } };
  }

  async pending(space: string | null, copy: string, mine: string | undefined, online: (device: string) => boolean): Promise<Out[]> {
    const out: Out[] = [];
    const verified = new Map<Waiting, boolean>();
    if (this.asks.size) this.store.access?.begin();
    for (const item of this.asks.values()) {
      // Old organization requests cannot establish who authorized the work. Personal queues remain readable.
      const { requester, home } = item;
      const allowed =
        !this.store.access ||
        (requester
          ? requester.space === space && (await this.store.access.member(requester.space, requester.user).catch(() => null))
          : !space?.startsWith('org_'));
      // A home must not finish joining with a partial queue. Retry before changing any entries.
      if (allowed === null) {
        if (home.id === mine) return [{ to: copy, msg: retry }];
      } else verified.set(item, allowed);
    }
    for (const [{ requester, ...ask }, allowed] of verified) {
      if (!allowed) {
        out.push(await this.forget(ask.id));
        continue;
      }
      // If the membership service was down after persistence, a home already online did not hear this ask.
      const connected = online(ask.home.id) || mine === ask.home.id;
      const resend = requester?.unsent && connected;
      if (resend) {
        const waiting = { ...ask, requester: { user: requester.user, space: requester.space } };
        await this.store.ask?.(ask.id, waiting);
        this.asks.set(ask.id, waiting);
      }
      out.push({ to: resend ? 'all' : copy, msg: { t: 'ask', ask, online: connected } });
    }
    return out;
  }

  async receive(
    copy: string,
    who: Who,
    space: string | null,
    m: Extract<ToRoom, { t: 'ask' | 'done' | 'turn' | 'stop' }>,
    online: (device: string) => boolean,
  ): Promise<Out[]> {
    const back = (msg: FromRoom) => [{ to: copy, msg }];
    if (m.t === 'ask') {
      const a = m.ask;
      if (!a || typeof a.id !== 'string' || typeof a.chat !== 'string' || typeof a.home?.id !== 'string' || !a.input || typeof a.input !== 'object')
        return back({ t: 'error', error: 'an ask is not one this room takes' });
      const ask: Ask = {
        id: a.id.slice(0, 64),
        chat: a.chat.slice(0, 64),
        home: { id: a.home.id.slice(0, 64), name: String(a.home.name ?? '').slice(0, 80) },
        input: a.input,
        at: String(a.at ?? ''),
      };
      const queued: Waiting = space?.startsWith('org_') ? { ...ask, requester: { user: who.id, space } } : ask;
      await this.store.ask?.(ask.id, queued);
      this.asks.set(ask.id, queued);
      if (queued.requester && this.store.access) {
        this.store.access.begin();
        const accepted = await this.store.access.allowed(who).catch(() => null);
        if (accepted === null) {
          queued.requester.unsent = true;
          await this.store.ask?.(ask.id, queued);
          return back(retry);
        }
        if (!accepted) {
          await this.forget(ask.id);
          return back({ t: 'error', error: 'this project is not yours' });
        }
      }
      return [{ to: 'all', msg: { t: 'ask', ask, online: online(ask.home.id) } }];
    }
    if (m.t === 'done') {
      if (typeof m.id !== 'string') return [];
      if (!this.asks.has(m.id)) return back({ t: 'done', id: m.id });
      return [await this.forget(m.id)];
    }
    if (m.t === 'stop') {
      if (typeof m.chat !== 'string') return [];
      return [{ to: 'all', msg: { t: 'stop', chat: m.chat } }];
    }
    if (m.t === 'turn') {
      if (typeof m.chat !== 'string' || !Array.isArray(m.messages)) return [];
      return [{ to: 'all', msg: { t: 'turn', by: copy, chat: m.chat, messages: m.messages } }];
    }
    return [];
  }
}
