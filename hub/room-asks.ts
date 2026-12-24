// Agent requests waiting for their home device. Author and space stay inside the sealed queue.
//
// The home device takes an ask before it runs it (sync.md#chats, formal/agent/Takeover.tla): the room gives that copy
// a lease under a new epoch, and from then on takes the run's changes, its tool checks and its done only under that
// lease. A taken ask is never handed back to its sender nor replayed as waiting while anything may have happened under
// it: when the lease ends without a result (the holder's device says hello as a new process, a person gives up on a
// silent holder, or the lease runs out with its holder away) the ask's outcome is unknown, and only a person's confirm
// runs it again. A lease under which nothing was done (no change landed, no tool was checked) ends as waiting.
import type { Ask, AskState, FromRoom, Landed, Lease, LeaseWhy, Origin, ToRoom } from '../core/sync-patch.ts';
import { ACCESS_ENDED } from '../ops/sync-kinds.ts';
import type { Who } from './base.ts';
import type { RoomAccess } from './room-access.ts';

type Out = { to: string; msg: FromRoom };
export interface AskStore {
  access?: RoomAccess;
  waiting?(): Promise<Waiting[]>;
  /** Keeps an ask until its home device ran it (null: done). */
  ask?(id: string, ask: Waiting | null): Promise<void>;
}

/** The copy holding an ask's lease: its name in the room, its device, the process it said hello from, the epoch, when
 * it was taken (ms), and since when its device has been away from the room (ms; none while it is there). */
export type Taken = { copy: string; device: string; proc?: string; epoch: number; at: number; away?: number };
/** from: the asking copy; state none: kept by a room from before leases (waiting); epoch: the last lease given;
 * acted: something was done under a lease since it last waited; commits: the changes that landed under it (the last
 * LANDED); confirmed: how many times a person asked for it again after an unknown outcome. */
export type Waiting = Ask & {
  requester?: { user: string; space: string; unsent?: true };
  from?: string;
  state?: AskState;
  epoch?: number;
  taken?: Taken;
  acted?: true;
  commits?: Landed[];
  confirmed?: number;
};

/** What the room knows of the copy that sent a message: its device and process (its hello's), and whether a copy (by
 * its name) only views now (undefined: not joined). */
export type Peer = {
  device?: string | null;
  proc?: string;
  reads?: (copy: string) => boolean | undefined;
  /** this socket only views (room-seat.ts) */ reader?: boolean;
};

/** The holder's device has been away for the lease's time. */
const gone = (t: Taken) => t.away !== undefined && Date.now() - t.away > LEASE_MS;

const retry: FromRoom = { t: 'error', code: 'retry', error: 'the room could not verify membership' };
/** A lease whose holder has been away this long ends (ms): its outcome is unknown when anything was done under it.
 * Counted from when the holder's device left the room, never from the take: a run longer than this keeps its lease
 * through a brief drop. */
export const LEASE_MS = 30 * 60_000;
/** The changes kept per ask that landed under its leases. */
const LANDED = 50;
/** Why the last asks forgotten went (cancelled for access, by a person): a fenced change or a check hears it. */
const ENDED = 200;

export class RoomAsks {
  private store: AskStore;
  private asks = new Map<string, Waiting>();
  private ended = new Map<string, LeaseWhy>();
  /** Each copy's device and process as its hello said them, for a room whose sockets do not say them (tests, a Hub on
   * Node): the Durable Object passes them with each message (Peer). */
  private copies = new Map<string, { device?: string; proc?: string }>();
  joined(copy: string, device: string | undefined, proc: string | undefined) {
    this.copies.set(copy, { device, proc });
  }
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
    // A connected home may already have queued this behind another turn; one that took it hears it at its next check.
    return Promise.all(mine.map((ask) => this.forget(ask.id, 'access')));
  }

  private async forget(id: string, why?: LeaseWhy): Promise<Out> {
    await this.store.ask?.(id, null);
    this.asks.delete(id);
    if (why) this.end(id, why);
    return { to: 'all', msg: { t: 'done', id, ...(why === 'cancelled' ? { why } : {}) } };
  }
  private end(id: string, why: LeaseWhy) {
    this.ended.set(id, why);
    if (this.ended.size > ENDED) this.ended.delete(this.ended.keys().next().value!);
  }

  private async put(a: Waiting) {
    await this.store.ask?.(a.id, a);
    this.asks.set(a.id, a);
  }

  /** An ask as every copy hears it: its state and lease (none from a room from before), never its requester. */
  private told(w: Waiting, online: boolean): FromRoom {
    const { requester: _r, from: _f, state, epoch: _e, taken, acted, commits, confirmed, ...ask } = w;
    return {
      t: 'ask',
      ask,
      online,
      state: state ?? 'waiting',
      ...(taken ? { taken: { copy: taken.copy, epoch: taken.epoch } } : {}),
      ...(acted ? { acted } : {}),
      ...(commits?.length ? { commits } : {}),
      ...(confirmed ? { confirmed } : {}),
    };
  }

  /** A lease ended with no result: unknown when anything was done under it, else waiting again. */
  private async lapse(a: Waiting): Promise<Waiting> {
    const { taken: _t, ...rest } = a;
    const next: Waiting = { ...rest, state: a.acted ? 'unknown' : 'waiting' };
    await this.put(next);
    return next;
  }

  async pending(space: string | null, copy: string, mine: string | undefined, online: (device: string) => boolean, proc?: string): Promise<Out[]> {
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
    for (let [item, allowed] of verified) {
      const { requester, ...ask } = item;
      if (!allowed) {
        out.push(await this.forget(ask.id, 'access'));
        continue;
      }
      // The holder's device is back as another process (it crashed or quit), or its lease ran out while it was away:
      // the lease ends, and every copy hears where the ask is now.
      const t = item.taken;
      const restarted = !!t && t.device === mine && !!proc && t.proc !== proc;
      const expired = !!t && !online(t.device) && t.device !== mine && gone(t);
      let lapsed = false;
      if (item.state === 'taken' && (restarted || expired)) {
        item = await this.lapse(item);
        lapsed = true;
      } else if (item.state === 'taken' && t?.away !== undefined && t.device === mine) item = await this.back(item);
      // If the membership service was down after persistence, a home already online did not hear this ask.
      const connected = online(ask.home.id) || mine === ask.home.id;
      const resend = requester?.unsent && connected;
      if (resend) {
        const waiting = { ...item, requester: { user: requester.user, space: requester.space } };
        await this.put(waiting);
        item = waiting;
      }
      // its home device is here again: every copy hears it is online (they were told it was away)
      out.push({ to: resend || lapsed || mine === ask.home.id ? 'all' : copy, msg: this.told(item, connected) });
    }
    return out;
  }

  /** A device's last copy left the room: the leases it holds count its time away from now, and every copy hears that
   * the asks for it wait on a device that is away. */
  async left(device: string, online: (device: string) => boolean): Promise<Out[]> {
    if (online(device)) return [];
    for (const a of this.asks.values())
      if (a.state === 'taken' && a.taken?.device === device && a.taken.away === undefined) await this.put({ ...a, taken: { ...a.taken, away: Date.now() } });
    return [...this.asks.values()].filter((a) => a.home.id === device).map((a) => ({ to: 'all', msg: this.told(a, false) }));
  }

  /** The holder's device is in the room again: its time away ends. */
  private async back(a: Waiting): Promise<Waiting> {
    const { away: _a, ...taken } = a.taken!;
    const next: Waiting = { ...a, taken };
    await this.put(next);
    return next;
  }

  /** Leases whose holder has been away LEASE_MS end (lapse): looked at with every message the room receives (RoomCore
   * receive), hellos included, as the room keeps no alarm of its own for them (a hello of the holder's device ends them
   * too: pending). A holder seen here again is no longer away; one away with no time noted (the room started again
   * without its socket's close, or closed a silent socket) is away from now. said: the message, when its sender signed
   * in: a hello's device is here. */
  async expire(online: (device: string) => boolean, said?: ToRoom): Promise<Out[]> {
    const here = said?.t === 'hello' ? said.device?.id : undefined;
    const out: Out[] = [];
    for (const a of this.asks.values()) {
      const t = a.taken;
      if (a.state !== 'taken' || !t) continue;
      if (t.device === here || online(t.device)) {
        if (t.away !== undefined) await this.back(a);
      } else if (t.away === undefined) await this.put({ ...a, taken: { ...t, away: Date.now() } });
      else if (gone(t)) out.push({ to: 'all', msg: this.told(await this.lapse(a), online(a.home.id)) });
    }
    return out;
  }

  /** Whether a change carrying this lease may apply now: null when it may, else why not. */
  holds(copy: string, lease: Lease): LeaseWhy | null {
    const a = this.asks.get(String(lease.ask));
    if (!a) return this.ended.get(String(lease.ask)) ?? 'gone';
    if (a.state === 'unknown') return 'unknown';
    if (a.state !== 'taken' || a.taken?.copy !== copy || a.taken.epoch !== lease.epoch) return 'stale';
    return null;
  }

  /** A change under a lease landed: the ask's outcome is no longer nothing. */
  async landed(lease: Lease, rev: number, from: Origin | undefined) {
    const a = this.asks.get(lease.ask);
    if (!a) return;
    const commits = (from?.commits ?? []).map((c) => ({ op: String(c.op).slice(0, 80), message: String(c.message).slice(0, 200) }));
    await this.put({ ...a, acted: true, commits: [...(a.commits ?? []), { rev, ...(commits.length ? { commits } : {}) }].slice(-LANDED) });
  }

  /** In one turn: the asker is still a member, its copy edits (when joined), and the home copy edits. retry: the
   * membership service could not say (a transient error is never a refusal: the copy asks again). */
  private async verify(a: Waiting, copy: string, peer: Peer): Promise<LeaseWhy | 'retry' | null> {
    if (peer.reads?.(copy)) return 'home';
    if (a.from && peer.reads?.(a.from)) return 'access';
    if (a.requester && this.store.access) {
      this.store.access.begin();
      const member = await this.store.access.member(a.requester.space, a.requester.user).catch(() => null);
      if (member === null) return 'retry';
      if (!member) return 'access';
    }
    return null;
  }

  async receive(
    copy: string,
    who: Who,
    space: string | null,
    m: Extract<ToRoom, { t: 'ask' | 'done' | 'turn' | 'stop' | 'take' | 'check' | 'confirm' | 'giveup' }>,
    online: (device: string) => boolean,
    peer: Peer = {},
  ): Promise<Out[]> {
    const ended = await this.expire(online);
    return [...ended, ...(await this.answer(copy, who, space, m, online, peer))];
  }

  private async answer(
    copy: string,
    who: Who,
    space: string | null,
    m: Extract<ToRoom, { t: 'ask' | 'done' | 'turn' | 'stop' | 'take' | 'check' | 'confirm' | 'giveup' }>,
    online: (device: string) => boolean,
    peer: Peer,
  ): Promise<Out[]> {
    const back = (msg: FromRoom) => [{ to: copy, msg }];
    const said = this.copies.get(copy);
    if (said) peer = { ...peer, device: peer.device ?? said.device, proc: peer.proc ?? said.proc };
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
      // the same ask again (its sender's answer was lost): where it is now, never a second entry
      const had = this.asks.get(ask.id);
      if (had) return back(this.told(had, online(ask.home.id)));
      const queued: Waiting = {
        ...(space?.startsWith('org_') ? { ...ask, requester: { user: who.id, space } } : ask),
        from: copy,
        state: 'waiting',
      };
      await this.put(queued);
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
          return back(ACCESS_ENDED);
        }
      }
      return [{ to: 'all', msg: this.told(queued, online(ask.home.id)) }];
    }
    if (m.t === 'take') {
      const a = typeof m.id === 'string' ? this.asks.get(m.id) : undefined;
      if (!a) return back({ t: 'lease', id: String(m.id), why: (typeof m.id === 'string' && this.ended.get(m.id)) || 'gone' });
      // its answer was lost: the same process asks again for the lease it holds
      if (a.state === 'taken' && a.taken?.copy === copy && a.taken.proc === peer.proc) return back({ t: 'taken', id: a.id, epoch: a.taken.epoch, by: copy });
      if (a.state === 'unknown') return back({ t: 'lease', id: a.id, why: 'unknown' });
      if (a.state === 'taken') return back({ t: 'lease', id: a.id, why: 'stale' });
      if (!peer.device || a.home.id !== peer.device) return back({ t: 'lease', id: a.id, why: 'stale' });
      const why = await this.verify(a, copy, peer);
      if (why === 'access') {
        // its asker may not change the project now: it never runs
        await this.forget(a.id, 'access');
        return [
          { to: copy, msg: { t: 'lease', id: a.id, why } },
          { to: 'all', msg: { t: 'done', id: a.id } },
        ];
      }
      if (why === 'retry') return back(retry);
      if (why) return back({ t: 'lease', id: a.id, why });
      const epoch = (a.epoch ?? 0) + 1;
      const taken: Waiting = {
        ...a,
        state: 'taken',
        epoch,
        taken: { copy, device: peer.device, ...(peer.proc ? { proc: peer.proc } : {}), epoch, at: Date.now() },
      };
      await this.put(taken);
      return [
        { to: copy, msg: { t: 'taken', id: a.id, epoch, by: copy } },
        { to: 'all', msg: this.told(taken, true) },
      ];
    }
    if (m.t === 'check') {
      if (typeof m.id !== 'string' || typeof m.epoch !== 'number') return [];
      const a = this.asks.get(m.id);
      const lost = this.holds(copy, { ask: m.id, epoch: m.epoch });
      if (!a || lost) return back({ t: 'lease', id: m.id, why: lost ?? 'gone' });
      const why = await this.verify(a, copy, peer);
      if (why === 'access') {
        await this.forget(a.id, 'access');
        return [
          { to: copy, msg: { t: 'lease', id: a.id, why } },
          { to: 'all', msg: { t: 'done', id: a.id } },
        ];
      }
      if (why === 'retry') return back(retry);
      if (why) return back({ t: 'lease', id: a.id, why });
      // a tool runs now: from here on its outcome is not nothing
      if (!a.acted) await this.put({ ...a, acted: true });
      return back({ t: 'checked', id: a.id, epoch: m.epoch });
    }
    if (m.t === 'confirm') {
      const a = typeof m.id === 'string' ? this.asks.get(m.id) : undefined;
      if (!a || a.state !== 'unknown') return a ? back(this.told(a, online(a.home.id))) : back({ t: 'done', id: String(m.id) });
      const { acted: _a, commits: _c, ...rest } = a;
      const again: Waiting = { ...rest, state: 'waiting', confirmed: (a.confirmed ?? 0) + 1 };
      await this.put(again);
      return [{ to: 'all', msg: this.told(again, online(a.home.id)) }];
    }
    if (m.t === 'giveup') {
      const a = typeof m.id === 'string' ? this.asks.get(m.id) : undefined;
      if (!a) return back({ t: 'done', id: String(m.id) });
      // only a silent holder: a home that is there finishes, or is stopped
      if (a.state !== 'taken' || !a.taken || online(a.taken.device)) return back(this.told(a, online(a.home.id)));
      return [{ to: 'all', msg: this.told(await this.lapse(a), false) }];
    }
    if (m.t === 'done') {
      if (typeof m.id !== 'string') return [];
      const a = this.asks.get(m.id);
      if (!a) return back({ t: 'done', id: m.id });
      if (typeof m.epoch === 'number') {
        // the holder's result, under the lease it holds now; a stale one is refused (its changes were fenced too)
        const why = this.holds(copy, { ask: m.id, epoch: m.epoch });
        return why ? back({ t: 'lease', id: m.id, why }) : [await this.forget(m.id)];
      }
      // untaken: taken back by its sender (or run by a home from before); taken or unknown: a person cancels it, and
      // its home stops
      return [await this.forget(m.id, a.state === 'taken' || a.state === 'unknown' ? 'cancelled' : undefined)];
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
