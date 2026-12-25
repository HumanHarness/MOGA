// One LiveSync's cross-device chat queue. Room order, the home device and
// the lifetime of this copy determine which asks this process can run.
//
// The home takes an ask from the room before it runs it (sync.md#chats, formal/agent/Takeover.tla): the room's lease,
// under an epoch, travels with every change the run makes, its tool checks and its done, and the room takes none of
// them once the lease is not current. A lease this copy loses while its turn runs (cancelled, its asker lost access,
// taken over) stops the turn; what the turn still wrote is kept aside here, not sent, and the conversation says so.
// A room from before leases (its asks say no state) runs them as before, and the status says so.
import crypto from 'node:crypto';
import { logError } from '../core/log.ts';
import type { Applied, Ask, AskState, Device, FromRoom, Landed, Lease, LeaseWhy, ToRoom } from '../core/sync-patch.ts';
import { livePaths } from './live-files.ts';
import { syncKind } from './sync-kinds.ts';
import type { CopyKeep } from './live-keep.ts';
import type { LiveSyncOptions, Run } from './live-options.ts';
import { TURN_BEAT_MS, TurnStream } from './live-turn.ts';

/** A chat message as live sync shows it before the home device's turn is in the conversation. */
export type Shown = { id: string; role: 'user' | 'agent'; text: string; at: string; status?: 'running' | 'error'; later?: 'queued'; [k: string]: unknown };

/** What a person sees of an ask whose outcome nobody can confirm, and what they may do. */
export const UNKNOWN = '无法确认是否已执行';

type AskLink = {
  send: (message: ToRoom) => void;
  live: () => boolean;
  failed: (error: string) => void;
  pending: (file: string) => boolean;
  finished: (done: () => void) => void;
  /** This copy's name in the room. */
  you: () => string;
  /** The copy record: which asks this device ran (kept across a restart), and keeping that it ran one. */
  kept: () => CopyKeep;
  /** Keeps aside what the run wrote after its lease ended, and writes what happened into the conversation. */
  fence: (ask: Ask, why: LeaseWhy, landed: Landed[], run: Run) => Promise<void>;
};

type Known = {
  ask: Ask;
  online: boolean;
  state?: AskState;
  taken?: { copy: string; epoch: number };
  acted?: true;
  commits?: Landed[];
  confirmed?: number;
};
type Running = {
  ask: Ask;
  complete: boolean;
  epoch?: number;
  confirmed?: number;
  lost?: LeaseWhy;
  landed: Landed[];
  checked?: number;
  checks: number;
  /** when it started (ISO) */
  since: string;
  historyHead: string | null;
};
/** The message a run runs under in its conversation: the person's, keeping the ask's id; a run they confirmed after an
 * unknown outcome is a message of its own, so it is never taken for the first one, already answered. */
const messageOf = (r: Pick<Running, 'ask' | 'confirmed'>) => (r.confirmed ? `${r.ask.id}-r${r.confirmed}` : r.ask.id);
const runOf = (r: Running): Run => ({ chat: r.ask.chat, message: messageOf(r), since: r.since, historyHead: r.historyHead });
/** Why a tool may not run: the room refused or ended the lease (LeaseWhy), or the room could not be reached to ask
 * within CHECK_WAIT_MS (unreached: the lease is not lost, and the run's changes still go under it once back). */
export type Refusal = LeaseWhy | 'unreached';

/** A tool check the room answered stays good this long (ms) and for this many tools, within the same lease. */
const CHECK_FRESH_MS = 20_000;
const CHECK_REUSE = 8;
/** How long a tool waits for the room's answer, offline or not, before it is refused as unreached (ms): a check that
 * waits is sent again each time this copy joins the room again. */
export const CHECK_WAIT_MS = 30_000;
/** A turn running on another copy, not heard again this long (it is said every TURN_BEAT_MS): no longer shown (ms). */
export const TURN_SILENT_MS = 3 * TURN_BEAT_MS;
/** The same once the room said that copy left: time for a copy whose network dropped to be back, so a short drop
 * changes nothing on the screen (ms). */
export const TURN_BACK_MS = TURN_BEAT_MS + 5_000;

export class LiveAsks {
  private o: LiveSyncOptions;
  private link: AskLink;
  constructor(o: LiveSyncOptions, link: AskLink) {
    this.o = o;
    this.link = link;
  }
  /** Asks waiting for their home device, every copy's (and whether it is online); this copy's not yet sent. */
  private asks = new Map<string, Known>();
  private outbox = new Map<string, Ask>();
  /** A transport failure can strand an ask on either side of acceptance. */
  private awaiting = new Map<string, Ask>();
  private sentHere = new Set<string>();
  private pendingDone = new Set<string>();
  /** Asks this copy runs, as their chat's home, one after another. */
  private running?: Running;
  /** The ask this copy asked the room to take, until the room answers. */
  private taking?: string;
  /** A replay can need another done, never another run on this copy. */
  private finished = new Set<string>();
  /** The turns running here, said to the other copies. */
  private turns = new TurnStream();
  /** Each chat's turn as it grows on the copy running it (by), heard from the room, until it is not heard of again. */
  private streams = new Map<string, { by: string; messages: unknown[]; until: number; timer: ReturnType<typeof setTimeout> }>();
  /** Tool checks waiting on the room's answer: the lease they ask about, and what hears the answer. */
  private checks = new Map<string, { epoch: number; done: (why: Refusal | null) => void }>();
  /** Asks a person gave up on while their holder was silent with nothing done under them: cancelled once the room has
   * them waiting again (abandon). */
  private dropping = new Set<string>();
  /** The room said its asks without a state: a room from before leases. */
  legacy = false;

  /** Sends a message to a chat whose home is another device (sync.md#chats): the room keeps it until that device ran
   * it. Answers it. */
  ask(chat: string, home: Device, input: Record<string, unknown>): Ask {
    const ask: Ask = { id: `ask-${crypto.randomUUID()}`, chat, home, input, at: new Date().toISOString() };
    this.sentHere.add(ask.id);
    this.asks.set(ask.id, { ask, online: this.link.live(), state: 'waiting' });
    if (this.link.live()) this.dispatch(ask);
    else this.outbox.set(ask.id, ask);
    return ask;
  }

  private dispatch(ask: Ask) {
    this.awaiting.set(ask.id, ask);
    this.link.send({ t: 'ask', ask });
  }

  /** Takes back this copy's asks to a chat still waiting for its home device: answers their words, oldest first. One
   * its home took is never handed back (its tool may have run): it finishes there, or its outcome is unknown. */
  takeBack(chat: string): string[] {
    const mine = [...this.asks.values()]
      .filter((x) => x.ask.chat === chat && !x.online && this.sentHere.has(x.ask.id) && (x.state ?? 'waiting') === 'waiting')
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

  /** An ask of this chat whose outcome is unknown (its home's lease ended after something was done under it), with
   * the commits that landed under it; none when there is no such ask. */
  unknown(chat: string): { id: string; commits: Landed[] } | undefined {
    const x = [...this.asks.values()].find((k) => k.ask.chat === chat && this.uncertain(k));
    return x && { id: x.ask.id, commits: x.commits ?? [] };
  }
  /** Unknown in the room, or taken by a home that is gone after something was done under it. */
  private uncertain = (k: Known) => k.state === 'unknown' || (k.state === 'taken' && !k.online && !!k.acted);

  /** A person asks for an unknown ask to run again: the room puts it back to waiting. False: there is none such. */
  confirm(id: string): boolean {
    const k = this.asks.get(id);
    if (!k || k.state !== 'unknown' || !this.link.live()) return false;
    this.link.send({ t: 'confirm', id });
    return true;
  }
  /** An ask of this chat a person may give up on: its outcome is unknown, or its home went silent after taking it. */
  stuck(chat: string): string | undefined {
    return [...this.asks.values()].find((k) => k.ask.chat === chat && (this.uncertain(k) || (k.state === 'taken' && !k.online)))?.ask.id;
  }
  /** A person gives up on an ask: one whose home went silent after taking it becomes unknown when something was done
   * under it, else it waits again and is then cancelled (nothing ran: stopping it is what the person asked); one whose
   * outcome is unknown is let go. */
  abandon(id: string): boolean {
    const k = this.asks.get(id);
    if (!k || !this.link.live()) return false;
    if (k.state === 'taken' && !k.online) {
      if (!k.acted) this.dropping.add(id);
      this.link.send({ t: 'giveup', id });
    } else this.link.send({ t: 'done', id });
    return true;
  }

  /** A chat as this copy shows it: with the asks to it still waiting for their home device, and the turn running on
   * another copy as it grows (until the turn, sent whole, is in the conversation). */
  show<C extends { id: string; messages: Shown[] }>(c: C): C {
    const all = [...this.asks.values()].filter((x) => x.ask.chat === c.id).sort((a, b) => (a.ask.at < b.ask.at ? -1 : 1));
    const doubtful = all.filter(this.uncertain);
    const waiting = all.filter((x) => !this.uncertain(x));
    // the turn running on another copy, what of it is not in the conversation yet: the person's message, the reply
    const live = ((this.streams.get(c.id)?.messages as Shown[] | undefined) ?? []).filter((m) => !c.messages.some((x) => x.id === m.id));
    const replying = live.some((m) => m.role === 'agent');
    const unknown = [...this.awaiting.values()].filter((a) => a.chat === c.id && !this.asks.has(a.id));
    if (!waiting.length && !live.length && !unknown.length && !doubtful.length) return c;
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
    // a lease that ended after something was done under it: what landed, and what the person may do (never redone by
    // itself)
    for (const { ask, online, state, commits } of doubtful) {
      if (!c.messages.some((m) => m.id === ask.id)) messages.push({ id: ask.id, role: 'user', text: String(ask.input.text ?? ''), at: ask.at });
      messages.push({
        id: `${ask.id}-reply`,
        role: 'agent',
        text: state === 'taken' && !online ? `${ask.home.name}：电脑离线，${UNKNOWN}` : `${ask.home.name}：${UNKNOWN}`,
        at: ask.at,
        status: 'error',
        error: UNKNOWN,
        unknown: { ask: ask.id, commits: commits ?? [], actions: state === 'unknown' ? ['confirm', 'abandon'] : ['abandon'] },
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
      const taken = first.state === 'taken';
      messages.push({
        id: `${first.ask.id}-reply`,
        role: 'agent',
        text: first.online ? '' : taken ? `${first.ask.home.name}：电脑离线，已开始执行，等它重新连上` : `${first.ask.home.name}：电脑离线，上线后执行`,
        at: first.ask.at,
        status: 'running',
      });
    }
    return { ...c, messages };
  }

  receive(m: Extract<FromRoom, { t: 'ask' | 'done' | 'turn' | 'taken' | 'checked' | 'lease' }>) {
    if (m.t === 'ask') {
      this.awaiting.delete(m.ask.id);
      this.legacy = m.state === undefined;
      if (this.finished.has(m.ask.id) || this.link.kept().hasRun(m.ask.id)) {
        // run here already (or taken back): a replay needs only its done. One a person confirmed runs again.
        if (!m.confirmed) {
          if (m.state === 'taken' && m.taken?.copy !== this.link.you()) return;
          if (this.link.live()) this.link.send({ t: 'done', id: m.ask.id, ...(m.taken ? { epoch: m.taken.epoch } : {}) });
          else this.pendingDone.add(m.ask.id);
          return;
        }
        this.finished.delete(m.ask.id);
      }
      // given up on with nothing done under it: back to waiting, so the person's stop cancels it now
      if (this.dropping.has(m.ask.id) && m.state !== 'taken') {
        this.dropping.delete(m.ask.id);
        if (m.state === 'waiting' && this.link.live()) {
          this.link.send({ t: 'done', id: m.ask.id });
          return;
        }
      }
      this.asks.set(m.ask.id, {
        ask: m.ask,
        online: m.online,
        ...(m.state ? { state: m.state } : {}),
        ...(m.taken ? { taken: m.taken } : {}),
        ...(m.acted ? { acted: m.acted } : {}),
        ...(m.commits ? { commits: m.commits } : {}),
        ...(m.confirmed ? { confirmed: m.confirmed } : {}),
      });
      const r = this.running;
      // the lease this copy runs under is not the room's now
      if (r?.ask.id === m.ask.id && r.epoch !== undefined && (m.state !== 'taken' || m.taken?.copy !== this.link.you() || m.taken.epoch !== r.epoch))
        this.lose(m.state === 'unknown' ? 'unknown' : 'stale');
      this.o.onChat?.(m.ask.chat);
      return;
    }
    if (m.t === 'taken') {
      if (this.taking !== m.id) return;
      this.taking = undefined;
      const k = this.asks.get(m.id);
      if (!k || this.finished.has(m.id) || this.running) return;
      this.asks.set(m.id, { ...k, state: 'taken', taken: { copy: m.by, epoch: m.epoch } });
      this.start(k.ask, m.epoch, k.confirmed);
      return;
    }
    if (m.t === 'checked') {
      this.checks.get(m.id)?.done(null);
      return;
    }
    if (m.t === 'lease') {
      if (this.taking === m.id) {
        // refused: the room's ask says where it is now (or done, its asker gone)
        this.taking = undefined;
        if (m.why === 'gone' || m.why === 'access') this.asks.delete(m.id);
        else {
          const k = this.asks.get(m.id);
          if (k) this.asks.set(m.id, { ...k, state: m.why === 'unknown' ? 'unknown' : 'taken' });
        }
        return;
      }
      this.checks.get(m.id)?.done(m.why);
      if (this.running?.ask.id === m.id) this.lose(m.why);
      return;
    }
    if (m.t === 'done') {
      this.awaiting.delete(m.id);
      this.pendingDone.delete(m.id);
      const ask = this.asks.get(m.id)?.ask;
      if (this.sentHere.delete(m.id) || (ask && ask.home.id === this.o.device?.id)) this.finished.add(m.id);
      // cancelled while this copy runs it: its turn stops, and what it still writes stays here
      if (this.running?.ask.id === m.id && !this.running.complete) this.lose(m.why ?? 'gone');
      const chat = ask?.chat;
      this.asks.delete(m.id);
      if (chat && ![...this.asks.values()].some((x) => x.ask.chat === chat)) this.unstream(chat);
      if (chat) this.o.onChat?.(chat);
      return;
    }
    if (m.t === 'turn') {
      if (Array.isArray(m.messages)) {
        this.stream(m.chat, m.by, m.messages, TURN_SILENT_MS);
        for (const x of this.asks.values()) if (x.ask.chat === m.chat) x.online = true;
      }
      this.o.onChat?.(m.chat);
      return;
    }
  }

  private stream(chat: string, by: string, messages: unknown[], ms: number) {
    clearTimeout(this.streams.get(chat)?.timer);
    const timer = setTimeout(() => {
      this.unstream(chat);
      this.o.onChat?.(chat);
    }, ms);
    (timer as { unref?: () => void }).unref?.();
    this.streams.set(chat, { by, messages, until: Date.now() + ms, timer });
  }
  private unstream(chat: string) {
    clearTimeout(this.streams.get(chat)?.timer);
    this.streams.delete(chat);
  }

  /** A copy left the room (closed, its network gone, let go of the project): the turns it runs are shown until it had
   * time to come back and say them again, never longer than without this word. */
  private left(by: string) {
    for (const [chat, s] of this.streams) if (s.by === by) this.stream(chat, by, s.messages, Math.min(TURN_BACK_MS, Math.max(0, s.until - Date.now())));
  }

  /** A file was written here: a conversation whose turn runs here is said to the others. Nothing goes out while this
   * copy is not joined (the room refuses one that has not said hello); joined, the turn is said again. */
  wrote(rel: string, abs: string) {
    const held = () => !!this.o.holds?.(rel);
    this.turns.note(rel, abs, held, (chat, messages) => void (this.link.live() && this.link.send({ t: 'turn', chat, messages })));
  }

  /** A copy's presence, or the room's own word that it left: an empty list that names no device. */
  present(m: Extract<FromRoom, { t: 'presence' }>) {
    if (!m.list.length && m.device === undefined) this.left(m.by);
  }

  /** This copy stopped. */
  stop() {
    this.turns.stop();
    for (const chat of this.streams.keys()) this.unstream(chat);
  }

  /** The room did not apply a change made under this lease: the run lost it. */
  fenced(id: string, why: LeaseWhy) {
    if (this.running?.ask.id === id) this.lose(why);
  }

  /** A change made under this lease landed in the room: its revision and the commits it carried. */
  landed(lease: Lease, m: Applied) {
    const commits = (m.from?.commits ?? []).map((c) => ({ op: c.op, message: c.message }));
    if (this.running?.ask.id === lease.ask && this.running.epoch === lease.epoch)
      this.running.landed.push({ rev: m.rev, ...(commits.length ? { commits } : {}) });
  }

  private lose(why: LeaseWhy) {
    const r = this.running;
    if (!r || r.epoch === undefined) return;
    // a more precise reason replaces 'gone' (a done heard before the room's fence said why)
    if (r.lost && r.lost !== 'gone') return;
    const first = !r.lost;
    r.lost = why;
    this.checks.get(r.ask.id)?.done(why);
    if (first) this.o.stop?.(r.ask.chat);
  }

  /** The lease the changes sent now are made under: the run in progress here, while its lease holds. */
  lease(): Lease | undefined {
    const r = this.running;
    return r && r.epoch !== undefined && !r.lost ? { ask: r.ask.id, epoch: r.epoch } : undefined;
  }
  /** The ask running here under a lease (lost or not), until its end is told. */
  runs(): Run | undefined {
    return this.running?.epoch === undefined ? undefined : runOf(this.running);
  }
  /** The run in progress lost its lease: what changes here is kept aside once it ends, not sent. */
  fencing(): boolean {
    return this.settingAside || !!this.running?.lost;
  }

  /** Before a tool of a turn for this message in this chat: null when it may run (the room says the lease holds and its
   * asker may still edit, or said so a moment ago), else why not. Undefined unless the ask running here under a lease
   * runs under this message and its turn has not ended: a turn of the person's own in the same chat (before the ask's,
   * or after it while its end is not told yet) is theirs, never checked against the ask's lease. Offline, the check
   * waits for this copy to join again (sent again then) up to CHECK_WAIT_MS: a network drop is never a refusal, only
   * the room's answer is (formal/agent/Takeover.tla Drop). */
  gate(chat: string, message: string): ((tool: string) => Promise<Refusal | null>) | undefined {
    const r = this.running;
    if (!r || r.complete || r.ask.chat !== chat || r.epoch === undefined || messageOf(r) !== message) return undefined;
    return async () => {
      if (r.lost) return r.lost;
      if (r.checked && Date.now() - r.checked < CHECK_FRESH_MS && r.checks < CHECK_REUSE) {
        r.checks++;
        return null;
      }
      const why = await new Promise<Refusal | null>((resolve) => {
        const timer = setTimeout(() => done('unreached'), CHECK_WAIT_MS);
        const done = (w: Refusal | null) => {
          clearTimeout(timer);
          if (this.checks.get(r.ask.id)?.done === done) this.checks.delete(r.ask.id);
          resolve(w);
        };
        this.checks.get(r.ask.id)?.done('unreached');
        this.checks.set(r.ask.id, { epoch: r.epoch!, done });
        if (this.link.live()) this.link.send({ t: 'check', id: r.ask.id, epoch: r.epoch! });
      });
      // unreached: this tool does not run, the lease stays (what ran under it goes to the room once back)
      if (why && why !== 'unreached') this.lose(why);
      else if (!why) {
        r.checked = Date.now();
        r.checks = 1;
      }
      return why;
    };
  }

  joined() {
    // Hello replays the room's outstanding asks next. Discard stale queue entries.
    // Once sent, a request may already have had side effects even if its echo was lost.
    const chats = new Set([...this.asks.values()].map((x) => x.ask.chat));
    for (const id of this.asks.keys()) if (!this.outbox.has(id)) this.asks.delete(id);
    // this copy was away: the others say the turns still running within TURN_BEAT_MS
    for (const [chat, s] of this.streams) this.stream(chat, s.by, s.messages, TURN_SILENT_MS);
    this.taking = undefined;
    this.flush();
    this.turns.again();
    // a tool's check that waited while this copy was away (or whose answer the dropped socket lost) is asked again
    if (this.link.live()) for (const [id, c] of this.checks) this.link.send({ t: 'check', id, epoch: c.epoch });
    for (const chat of chats) this.o.onChat?.(chat);
  }

  flush() {
    if (!this.link.live()) return;
    for (const id of this.pendingDone) this.link.send({ t: 'done', id });
    for (const ask of this.outbox.values()) {
      this.asks.set(ask.id, { ask, online: true, state: 'waiting' });
      this.dispatch(ask);
      this.outbox.delete(ask.id);
    }
  }

  private settingAside = false;
  /** Consult the current queue after each delivery. An ask taken back during an
   * earlier turn must never start. Complete only after the room has the chat. */
  advance() {
    if (this.settingAside || this.link.kept().interrupted) return;
    if (!this.link.live() || !this.o.device || !this.o.run) return;
    if (this.running) {
      const r = this.running;
      const file = `chats/${r.ask.chat}.json`;
      if (!r.complete || (!r.lost && this.link.pending(file))) return;
      this.running = undefined;
      // a lease taken over or given up on leaves the ask to the room: it may wait again (nothing was done under it)
      if (!r.lost || r.lost === 'gone' || r.lost === 'access' || r.lost === 'cancelled') {
        this.finished.add(r.ask.id);
        void this.link.kept().keepRan(r.ask.id);
      }
      if (r.lost) {
        const { ask, lost, landed } = r;
        // a fence that failed (a file it could not read or copy) is logged; what it had not set aside stays on disk
        this.settingAside = true;
        this.link
          .fence(ask, lost, landed, runOf(r))
          .then(async () => {
            await this.link.kept().endRun(ask.id);
            this.settingAside = false;
            this.link.finished(() => {});
          })
          .catch((e) => logError('sync.fence', e));
        return;
      }
      void this.link.kept().endRun(r.ask.id);
      this.link.send({ t: 'done', id: r.ask.id, ...(r.epoch !== undefined ? { epoch: r.epoch } : {}) });
    }
    if (this.taking) return;
    const me = this.o.device.id;
    for (const k of this.asks.values()) {
      const { ask } = k;
      if (ask.home.id !== me || this.finished.has(ask.id) || this.link.kept().hasRun(ask.id)) continue;
      // the lease this process holds (its taken answer was lost on a dropped socket): it goes on under it
      if (k.state === 'taken' && k.taken?.copy === this.link.you()) {
        this.start(ask, k.taken.epoch, k.confirmed);
        return;
      }
      if (k.state === 'taken' || k.state === 'unknown') continue;
      // a room from before leases: run it as before
      if (k.state === undefined) {
        this.start(ask, undefined);
        return;
      }
      this.taking = ask.id;
      this.link.send({ t: 'take', id: ask.id });
      return;
    }
  }

  private start(ask: Ask, epoch: number | undefined, confirmed?: number) {
    const run: Running = {
      ask,
      complete: false,
      landed: [],
      checks: 0,
      since: new Date().toISOString(),
      historyHead: this.link.kept().historyHead(),
      ...(epoch !== undefined ? { epoch } : {}),
      ...(confirmed ? { confirmed } : {}),
    };
    this.running = run;
    void this.runAsk(run);
  }

  // Only a completed turn can vouch for the absence of a file. If the scan
  // or save fails, recovery still has the original, conservative marker.
  async toolsEnded(dir: string, message: string) {
    const r = this.running;
    if (!r || r.epoch === undefined || !this.o.keep || messageOf(r) !== message) return;
    try {
      const files = livePaths(dir, (f) => syncKind(f)?.when === 'live');
      await this.link.kept().toolsEnded(message, files);
    } catch (e) {
      logError('sync.ask_files', e);
    }
  }

  private async runAsk(run: Running) {
    if (run.epoch !== undefined && this.o.keep) {
      const saved = await this.link.kept().beginRun({ ...runOf(run), ask: run.ask.id, epoch: run.epoch });
      if (!saved) {
        const error = 'Unable to save the chat lease. Check local storage and reconnect.';
        logError('sync.ask', new Error(error));
        this.running = undefined;
        this.link.failed(error);
        return;
      }
    }
    try {
      if (!run.lost) {
        // the person's message keeps the ask's id; a run they confirmed after an unknown outcome is a message of its own
        // (the first one's conversation stays as it was), so it is never taken for that one already answered
        await this.o.run!(run.ask.chat, run.ask.input, messageOf(run));
      }
    } catch {}
    this.link.finished(() => {
      run.complete = true;
    });
  }
}
