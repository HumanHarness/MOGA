// Live sync, this copy's side (docs/decisions/sync.md): keeps a project's files in step with its room on the Hub
// (hub/room.ts). What this copy wrote is sent as changes per property (core/sync-patch.ts); what the room applied, from
// any copy, is written here. This copy's edits not yet answered by the room are kept on top of what it receives, so
// another copy's change never undoes one made here, and a change the room answered otherwise is taken as the room has it.
//
// The room's copy of the files (`shadow`, kept in the MOGA home so it outlives a restart) is what both sides agree on;
// what this copy changed is always the difference between it and the files on disk, so nothing is queued apart from the
// files themselves: an edit made while the app was closed, by an agent or in an editor, is sent when it opens.
//
// Atomic (sync.md#atomic): files are read and written under the project's lock (history.exclusiveDir), so a read never
// sees half of an operation and an operation never sees half of a remote change; one message carries what operations
// since the last one changed, the room applies it as one revision, and a remote change is its own commit in history.
//
// The link to the room is a state machine (ops/live-link.ts, sync.md#reconnect).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyAll,
  diffFiles,
  formatFile,
  isBytes,
  readOnly,
  same,
  type Applied,
  type Ask,
  type Bytes,
  type Change,
  type Device,
  type Files,
  type FromRoom,
  type Origin,
  type RoomPresence,
  type ToRoom,
} from '../core/sync-patch.ts';
import { keepView, syncedBytes, syncedNow } from './sync-kinds.ts';
import { TsxFiles } from './live-tsx.ts';
import { hashFile, livePointer, type Cached } from './cloud.ts';
import { trySealOf } from './seal.ts';
import { dropLater } from './media-later.ts';
import { flightOf, move, stateOf, unsureOf, type Link } from './live-link.ts';
import { CopyKeep } from './live-keep.ts';
import { TurnStream } from './live-turn.ts';
import type { LiveSyncOptions, Socket, SyncState, SyncStatus } from './live-options.ts';
import { overlap, Overs } from './live-over.ts';
import { ANSWER_MS, AnswerWatch, helloWait } from './live-answer.ts';
import { livePaths, pickFiles } from './live-files.ts';
import { FileStamps } from './live-stamps.ts';

export type { Agreed, CopyRecord, LiveSyncOptions, MediaMover, Socket, SyncState, SyncStatus } from './live-options.ts';

/** A chat message as live sync shows it before the home device's turn is in the conversation. */
type Shown = { id: string; role: 'user' | 'agent'; text: string; at: string; status?: 'running'; later?: 'queued'; [k: string]: unknown };

const READS = { keys: true, born: true } as const; // its hello: it reads `@<prop>` keyframes, birth stamps (BORN)
export class LiveSync {
  readonly dir: string;
  readonly room: string;
  private o: LiveSyncOptions;
  /** The project as the room has it, at `rev`; null until the room first answered. */
  private shadow: Files | null = null;
  /** The documents as this copy started, until it agreed on a project with the room: kept under what changes here. */
  private base: Files | null = null;
  private rev = 0;
  /** This copy's id and numbers, kept across a restart where the host keeps them (live-keep.ts). */
  private readonly kept: CopyKeep;
  /** The link to the room: one change on its way at a time, so a change never lands after another copy's later one. */
  private link: Link = { s: 'connecting' };
  /** This copy's name in the room. */ private you = '';
  /** The room takes keyframes per prop (`@<prop>`, sync.md#keyframes), as its hello's answer said. */ private keys = false;
  /** Files written here since the room last agreed with them. */ private dirty = new Set<string>();
  /** True while this copy writes what the room sent, so those writes are not sent back. */ private writing = false;
  /** Everything this copy does with the files, one after another: what the room says, what is sent. */
  private chain: Promise<void> = Promise.resolve();
  private socket: Socket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stamps = new FileStamps(() => [this.dir, this.localPaths()]);
  /** a file gone from disk by design (a lazy copy's file left in the cloud, one still on its way), not removed here */
  private byDesign = (f: string) => this.away.has(f) || this.fetching.has(f);
  private retry = 0;
  /** the room's `retry` answers in a row */ private refusals = 0;
  /** the wait for the room's answer to the change on its way (live-answer.ts) */ private watch = new AnswerWatch();
  private stopped = false;
  private dropped = 0;
  /** TSX files: held while they do not parse, canonical bytes (live-tsx.ts) */ private readonly tsx = new TsxFiles();
  /** values overwritten one way or the other (sync.md#offline) */ private overs = new Overs();
  /** Bytes files on their way here: the room's pointer for each, which reading the file answers meanwhile (so a file
   * not yet here is never taken for one removed here). */
  private fetching = new Map<string, Bytes>();
  private fetches = new Set<Promise<void>>();
  private active = new Map<string, Promise<void>>();
  private hashes: Record<string, Cached> = {};
  private uploading: SyncStatus['uploading'];
  private incoming: Record<string, { done: number; total: number; name?: string }> = {};
  private received = new Map<string, number>();
  /** Bytes files left in the cloud (a lazy copy): the room's pointer for each, which reading the file answers. */
  private away = new Map<string, Bytes>();
  /** Whose commits a file's bytes held back from the last change come from: its own change says so too. */
  private later?: Origin;
  private full?: string;
  /** Why this copy only views (the room said so: 'read'), the plan's limit or taken over (moved); null when it edits. */
  private reading: { limit: number; moved?: true } | null = null;
  /** Asks waiting for their home device, every copy's (and whether it is online); this copy's not yet sent. */
  private asks = new Map<string, { ask: Ask; online: boolean }>();
  private outbox = new Map<string, Ask>();
  private sentHere = new Set<string>();
  private cancels = new Set<string>();
  /** Asks this copy runs, as their chat's home, one after another. */
  private runs: Promise<void> = Promise.resolve();
  private ran = new Set<string>();
  /** Each chat's turn as it grows on the copy running it, heard from the room. */
  private streams = new Map<string, unknown>();
  private turns = new TurnStream();
  error?: string;

  get state(): SyncState {
    return stateOf(this.link);
  }

  constructor(dir: string, room: string, o: LiveSyncOptions) {
    this.dir = dir;
    this.room = room;
    this.o = o;
    this.kept = new CopyKeep(o.copy, o.keep);
    if (o.agreed && !o.agreed.rev && !Object.keys(o.agreed.files).length) this.base = o.agreed.base ?? null;
    else if (o.agreed) {
      this.shadow = o.agreed.files;
      this.rev = o.agreed.rev;
      // what changed here while away: every file compared; a file still on its way is not a change here
      for (const [f, b] of Object.entries(o.agreed.fetching ?? {})) this.fetching.set(f, b);
      if (o.media?.lazy)
        for (const [f, v] of Object.entries(this.shadow)) if (isBytes(v) && !this.fetching.has(f) && !fs.existsSync(path.join(dir, f))) this.away.set(f, v);
      for (const f of [...this.localPaths(), ...Object.keys(this.shadow)]) this.dirty.add(f);
    }
    if (!this.shadow) this.base ??= this.read(this.localPaths().filter((f) => !syncedBytes(f)));
    // the change on its way when this copy last stopped (killed, or quit): unsure, as after a dropped socket
    if (this.kept.restored && this.shadow) this.link = { s: 'connecting', unsure: this.kept.restored };
  }

  start() {
    this.stopped = false;
    this.stamps.start(() => this.schedule());
    void this.tsx.ready().then(() => !this.stopped && this.open()); // TSX read as trees first (the web version loads its parser)
    // files whose bytes were on their way when this copy stopped
    if (this.o.media) for (const [f, b] of this.fetching) this.fetch(f, b, undefined);
    return this;
  }
  stop() {
    this.stopped = true;
    this.stamps.stop();
    this.watch.clear();
    this.turns.stop();
    const s = this.socket;
    this.socket = null;
    this.gone();
    s?.close();
  }
  status(): SyncStatus {
    return {
      room: this.room,
      state: this.state,
      rev: this.rev,
      ...(this.shadow ? {} : { joining: true }),
      ...(this.dropped ? { dropped: this.dropped } : {}),
      ...(this.tsx.held().length ? { held: this.tsx.held() } : {}),
      ...(this.overs.status() ? { over: this.overs.status() } : {}),
      ...(this.uploading ? { uploading: this.uploading } : {}),
      ...(Object.keys(this.incoming).length ? { incoming: { ...this.incoming } } : {}),
      ...(this.fetching.size
        ? { fetching: Object.fromEntries([...this.fetching].map(([f, b]) => [f, { done: this.received.get(f) ?? 0, total: b.$bytes.size }])) }
        : {}),
      ...(this.away.size ? { away: Object.fromEntries([...this.away].map(([f, b]) => [f, b.$bytes.size])) } : {}),
      ...(this.full ? { full: this.full } : {}),
      ...(this.error ? { error: this.error } : {}),
      ...(this.reading !== null ? { read: readOnly(this.reading.limit, this.reading.moved) } : {}),
    };
  }
  /** Resolves once everything this copy has to do with the files so far is done, files on their way included. */
  async idle(): Promise<void> {
    while (true) {
      await this.chain;
      if (!this.fetches.size) return;
      await Promise.all(this.fetches);
    }
  }

  /** Whether this copy carries the file: documents always, media when it can move bytes. */
  private carries = (rel: string) => (syncedNow(rel) && this.tsx.carries(rel)) || (!!this.o.media && syncedBytes(rel));

  /** Something wrote this path (absolute): sent to the room once the writes around it are done. */
  noteWrite(abs: string) {
    if (this.writing || this.o.share) return;
    const rel = path.relative(this.dir, abs).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return;
    this.schedule(); // anything heard (a lock, a commit): every file's stamp is looked at again before the next send
    // a folder written or removed whole stands for every file known under it
    const under = [...this.localPaths(), ...Object.keys(this.shadow ?? {})].filter((p) => rel === '' || p.startsWith(rel + '/'));
    for (const f of [rel, ...under]) if (this.carries(f)) this.dirty.add(f);
    // a conversation whose turn runs here: the turn so far goes to the other copies as it grows (live-turn.ts)
    const chat = /^chats\/([^/]+)\.json$/.exec(rel)?.[1];
    const held = () => !!this.o.holds?.(rel);
    if (chat && held()) this.turns.wrote(chat, abs, held, (messages) => this.send({ t: 'turn', chat, messages }));
  }

  /** Sends a message to a chat whose home is another device (sync.md#chats): the room keeps it until that device ran
   * it. Answers it. */
  ask(chat: string, home: Device, input: Record<string, unknown>): Ask {
    const ask: Ask = { id: `ask-${crypto.randomUUID()}`, chat, home, input, at: new Date().toISOString() };
    this.outbox.set(ask.id, ask);
    this.sentHere.add(ask.id);
    this.asks.set(ask.id, { ask, online: false });
    if (this.state === 'live') this.send({ t: 'ask', ask });
    this.emit();
    return ask;
  }

  /** Asks the copy running a chat's turn (its home device) to stop it. */
  stopTurn(chat: string) {
    this.send({ t: 'stop', chat });
  }

  /** Takes back this copy's asks to a chat still waiting for its home device: answers their words, oldest first. */
  takeBack(chat: string): string[] {
    const mine = [...this.asks.values()].filter((x) => x.ask.chat === chat && this.sentHere.has(x.ask.id)).sort((a, b) => (a.ask.at < b.ask.at ? -1 : 1));
    for (const { ask } of mine) {
      this.asks.delete(ask.id);
      // one the room never had needs no word; one it has is taken back now, or once this copy is back
      if (this.outbox.delete(ask.id)) continue;
      this.cancels.add(ask.id);
      if (this.state === 'live') this.send({ t: 'done', id: ask.id });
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
    if (!waiting.length && !live.length) return c;
    const messages = [...c.messages];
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

  /** The overwritten values to put back (the person asked), as changes to write here; said no more after. */
  overBack(): Change[] {
    const back = this.overs.restore();
    this.emit();
    return back;
  }

  /** Sends what is held back once nothing holds it (a turn ended). */
  poke() {
    if (this.dirty.size) this.schedule();
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.writing && !this.o.share) for (const f of this.stamps.changed(this.byDesign)) this.dirty.add(f);
      this.queue(() => this.flush());
    }, this.o.gather ?? 30);
  }

  private queue(fn: () => void | Promise<void>) {
    this.chain = this.chain.then(fn).catch(() => {});
  }
  private lock<T>(fn: () => T): Promise<T> {
    return this.o.lock ? this.o.lock(fn) : Promise.resolve(fn());
  }

  /** Sends what changed here since the room last agreed: read under the project's lock, so only whole operations. */
  private async flush() {
    if (!this.shadow || this.link.s !== 'idle' || !this.dirty.size || this.o.share) return;
    const shadow = this.shadow;
    // a reader sends nothing (the room takes nothing from it); what changed here waits until it edits again
    if (this.reading !== null) return;
    const ready = [...this.dirty].filter((f) => !this.o.holds?.(f));
    if (!ready.length) return;
    const out = await this.lock(() => {
      const local = this.read(ready);
      const all = diffFiles(shadow, local, ready, { keys: this.keys });
      for (const f of ready) if (same(shadow[f], local[f])) this.dirty.delete(f);
      // the documents go ahead of a file's bytes still to upload, so an edit never waits on a large file: the other
      // copies name the file meanwhile and show it coming (its upload's progress); its bytes follow in the next change
      const bytes = (c: (typeof all)[number]) => 'value' in c && isBytes(c.value) && !!this.o.media;
      const changes = all.some(bytes) && !all.every(bytes) ? all.filter((c) => !bytes(c)) : all;
      let from = changes.length ? this.o.origin?.() : undefined;
      // the bytes' change, sent next, says it comes from the same commits as the documents it was held back from
      if (from && !from.commits?.length && this.later) from = this.later;
      this.later = changes.length < all.length ? from : undefined;
      return { changes, from };
    });
    if (!out.changes.length || this.link.s !== 'idle') return;
    const flight = await this.kept.next(out.changes);
    // the socket dropped meanwhile: never sent (the kept record says so: the room never applied that number)
    if (this.link.s !== 'idle' || !this.socket) return;
    const send = () => {
      const sending: Link = { s: 'sending', flight };
      this.link = move(this.link, sending);
      const s = this.socket!;
      const still = () => this.link === sending && this.socket === s;
      this.watch.arm(this.o.answerMs ?? ANSWER_MS, still, () => this.lost(s, true));
      const over = this.overs.take(out.changes, this.shadow!);
      const seed = this.base && !Object.keys(this.shadow!).length ? { seed: true as const } : {};
      this.send({ t: 'change', seq: flight.seq, changes: out.changes, ...seed, ...(out.from ? { from: out.from } : {}), ...(over.length ? { over } : {}) });
    };
    if (!out.changes.some((c) => 'value' in c && isBytes(c.value) && this.o.media)) return send();
    // a file's bytes go up to the Hub first, so no copy ever hears of a file it cannot fetch
    const up: Link = { s: 'uploading', flight };
    this.link = move(this.link, up);
    for (const c of out.changes) {
      if (!('value' in c) || !isBytes(c.value) || !this.o.media) continue;
      const f = c.value.$bytes;
      try {
        await this.o.media.upload(path.join(this.dir, c.file), c.file, f, (done, total) => {
          this.uploading = { file: c.file, done, total };
          this.send({ t: 'progress', file: c.file, done, total, ...(this.o.device ? { name: this.o.device.name } : {}) });
          this.emit();
        });
        this.full = undefined;
      } catch (e) {
        // not sent: the file stays changed here and goes again later (a cut upload resumes at the next chunk)
        const message = (e as Error).message;
        if (/full|413/.test(message)) this.full = c.file;
        this.uploading = undefined;
        if ((this.link as Link) === up) this.link = move(this.link, { s: 'idle' });
        this.emit();
        setTimeout(() => !this.stopped && this.schedule(), 30_000);
        return;
      } finally {
        this.uploading = undefined;
      }
    }
    // the socket dropped meanwhile: never sent, so nothing is unsure; the change is still on disk and measured again
    if ((this.link as Link) === up) send();
  }

  private open() {
    const l = this.link;
    this.link = move(this.link, { s: 'connecting', ...(l.s === 'offline' || l.s === 'connecting' ? (l.unsure ? { unsure: l.unsure } : {}) : {}) });
    this.emit();
    const s = this.o.connect();
    this.socket = s;
    s.onopen = () => {
      if (this.socket !== s) return;
      this.retry = 0;
      // a copy that has the project says which revision, and catches up from it; a new one gets the whole project. Its
      // id and last number: the answer says whether the change on its way when the socket dropped was applied
      const has = { ...(this.shadow ? { rev: this.rev } : {}), ...(this.o.device ? { device: this.o.device } : {}), ...(this.o.fp ? { fp: this.o.fp } : {}) };
      const { id: copy, seq } = this.kept;
      this.send({ t: 'hello', ...(this.o.share ? { share: this.o.share } : { token: this.o.token() }), copy, seq, ...READS, ...has });
    };
    s.onmessage = (e) => {
      let m: FromRoom;
      try {
        m = JSON.parse(String(e.data)) as FromRoom;
      } catch {
        return;
      }
      // what a socket this copy gave up said is not heard: the next hello's answer has it
      this.queue(() => (this.socket === s ? this.receive(m) : undefined));
    };
    s.onerror = () => {};
    s.onclose = () => this.lost(s);
  }

  /** The socket is lost (close: let go here, the room having applied none of the change on its way, `retry`, or never
   * answered): offline, and hello again later; what is still changed here is sent then (its answer says what landed). */
  private lost(s: Socket, close = false) {
    if (this.socket !== s) return;
    this.socket = null;
    if (close) s.close();
    if (this.stopped || this.link.s === 'error') return;
    this.gone();
    this.emit();
    setTimeout(() => !this.stopped && this.open(), helloWait(this.retry++, this.refusals));
  }

  /** The socket is gone: offline, with the change that was on its way unsure (the room may have applied it). */
  private gone() {
    if (this.link.s === 'error') return;
    const unsure = unsureOf(this.link);
    this.link = move(this.link, { s: 'offline', ...(unsure ? { unsure } : {}) });
  }

  /** Tells the other copies who is on the project on this device (a viewer tells nothing); fresh: just joined. */
  sayPresence(list: RoomPresence[], fresh = false) {
    if (!this.o.share) this.send({ t: 'presence', list, ...(this.o.device ? { device: this.o.device.name } : {}), ...(fresh ? { fresh: true } : {}) });
  }
  private send(m: ToRoom) {
    this.socket?.send(JSON.stringify(m));
  }
  private emit() {
    this.o.onState?.(this.status());
  }
  private agreed() {
    const base = this.base && !Object.keys(this.shadow ?? {}).length ? { base: this.base } : {};
    if (this.shadow)
      this.o.onAgreed?.({ rev: this.rev, files: this.shadow, ...base, ...(this.fetching.size ? { fetching: Object.fromEntries(this.fetching) } : {}) });
  }

  /** What the room said. */
  private async receive(m: FromRoom) {
    if (m.t === 'state' || m.t === 'catchup') this.keys = m.keys === true;
    if (m.t === 'read') {
      this.reading = m.limit === null ? null : { limit: m.limit, ...(m.moved ? { moved: m.moved } : {}) };
      this.emit();
      // editing again: what waited goes now
      if (m.limit === null) await this.flush();
      return;
    }
    if (m.t === 'error' && m.code === 'retry') {
      this.refusals++;
      if (this.socket) this.lost(this.socket, true);
      return;
    }
    if (m.t === 'error' && m.code === 'read') {
      this.error = m.error;
      this.emit();
      return;
    }
    if (m.t === 'error') {
      this.link = move(this.link, { s: 'error' });
      this.error = m.error;
      this.emit();
      this.socket?.close();
      return;
    }
    if (m.t === 'state') {
      const l = this.link;
      if (l.s === 'offline' || l.s === 'error') return;
      // this copy's change: in this state when the room says it applied it; else still on its way on this socket (a
      // resync), kept on top; else never applied, and measured again from disk (so too with a room from before: no last)
      const flight = l.s === 'connecting' ? l.unsure : flightOf(l);
      const inState = !!flight && !m.refused && typeof m.last === 'number' && m.last >= flight.seq;
      const onWay = !!flight && !inState && !m.refused && typeof m.last === 'number' && (l.s === 'sending' || l.s === 'uploading');
      const sent = flight && (inState || onWay) ? flight.changes : [];
      let took = false;
      await this.lock(() => {
        if (this.link !== l) return;
        took = true;
        this.you = m.you;
        // joining a room with a project before agreeing on one (or with this copy's first upload not applied): the
        // room's project, with what changed here since this copy started on top (formal/system, KeepBase)
        if (this.base && (m.rev > 0 || Object.keys(m.files).length) && !Object.keys(this.shadow ?? {}).length) {
          this.shadow = this.base;
          for (const f of this.localPaths()) this.dirty.add(f);
        }
        if (!this.shadow) {
          // a new room: this copy's project starts it
          this.shadow = {};
          for (const f of this.localPaths()) this.dirty.add(f);
        } else {
          // back after a gap (or a restart): what changed here is kept on top of the room's project as it is now; a change
          // on its way the room never applied is measured again from disk, so its files are changed here
          if (flight && !inState && !onWay) for (const c of flight.changes) this.dirty.add(c.file);
          for (const f of this.stamps.changed(this.byDesign)) this.dirty.add(f); // a write no operation said it made is a change here
          const here = new Set([...this.dirty, ...sent.map((c) => c.file)]);
          const files = new Set([...here, ...Object.keys(this.shadow), ...Object.keys(m.files)]);
          const base = this.pick(here, sent);
          const [local, theirs] = [this.read(here), diffFiles(this.shadow, m.files, files)];
          this.shadow = m.files;
          const next = this.pick(files, onWay ? sent : []);
          const mine = this.tsx.measure(base, local, here, next, sent);
          this.overs.note(overlap(mine, theirs, undefined));
          // a change of this copy's to what another copy removed meanwhile cannot stay: dropped, and counted
          this.dropped += mine.length - applyAll(next, mine).length;
          this.writeLocal(files, next, true);
        }
        this.rev = m.rev;
        if (!onWay) this.link = move(this.link, { s: 'idle' });
      });
      if (!took) return;
      this.kept.heard(m.last);
      await this.kept.settle(this.link);
      this.error = undefined;
      this.emit();
      this.agreed();
      await this.flush();
      return;
    }
    if (m.t === 'ask') {
      this.outbox.delete(m.ask.id);
      this.asks.set(m.ask.id, { ask: m.ask, online: m.online });
      if (this.o.device && this.o.run && m.ask.home.id === this.o.device.id && !this.ran.has(m.ask.id)) this.runAsk(m.ask);
      this.emit();
      this.o.onChat?.(m.ask.chat);
      return;
    }
    if (m.t === 'done') {
      this.cancels.delete(m.id);
      const chat = this.asks.get(m.id)?.ask.chat;
      this.asks.delete(m.id);
      if (chat && ![...this.asks.values()].some((x) => x.ask.chat === chat)) this.streams.delete(chat);
      this.emit();
      if (chat) this.o.onChat?.(chat);
      return;
    }
    if (m.t === 'turn') {
      if (m.by === this.you) return;
      if (Array.isArray(m.messages)) this.streams.set(m.chat, m.messages);
      this.o.onChat?.(m.chat);
      return;
    }
    if (m.t === 'stop') {
      this.o.stop?.(m.chat);
      return;
    }
    if (m.t === 'presence') {
      if (m.by !== this.you) this.o.onPresence?.(m.by, m.list, m.device, m.fresh === true);
      return;
    }
    if (m.t === 'progress') {
      if (m.by === this.you) return;
      this.incoming[m.file] = { done: m.done, total: m.total, ...(m.name ? { name: m.name } : {}) };
      this.emit();
      return;
    }
    if (m.t === 'catchup') {
      // back with the project at a revision the room still had: what changed since, in order, then live; what changed
      // here meanwhile is still on disk and is sent after it
      const l = this.link;
      if (!this.shadow || l.s !== 'connecting') return;
      this.you = m.you;
      // the change on its way when the socket dropped, applied, is answered among these; else measured again from disk
      const applied = !!l.unsure && typeof m.last === 'number' && m.last >= l.unsure.seq;
      if (!applied) for (const c of l.unsure?.changes ?? []) this.dirty.add(c.file);
      this.link = move(this.link, { s: 'catching', ...(applied ? { flight: l.unsure } : {}) });
      this.kept.heard(m.last);
      await this.kept.settle(this.link);
      for (const a of m.applied) {
        if (!(await this.applyRemote(a))) return;
        await this.kept.settle(this.link);
      }
      if (this.link.s !== 'catching') return;
      if (this.rev !== m.rev) {
        this.send({ t: 'resync' });
        return;
      }
      this.link = move(this.link, { s: 'idle' });
      this.error = undefined;
      this.emit();
      this.agreed();
      this.sendAsks();
      await this.flush();
      return;
    }
    if (m.t === 'applied') {
      if (m.by === this.you) this.refusals = 0;
      if (!(await this.applyRemote(m))) return;
      await this.kept.settle(this.link);
      this.emit();
      this.agreed();
      await this.flush();
    }
  }

  private sendAsks() {
    for (const id of this.cancels) this.send({ t: 'done', id });
    for (const ask of this.outbox.values()) this.send({ t: 'ask', ask });
  }

  /** Runs an ask, this device being its chat's home, after the ones before it; says it is done once the turn, sent
   * whole, is in the room, so a copy that hears it is done already has the conversation. */
  private runAsk(ask: Ask) {
    this.ran.add(ask.id);
    this.runs = this.runs.then(async () => {
      try {
        await this.o.run!(ask.chat, ask.input);
      } catch {}
      this.poke();
      const file = `chats/${ask.chat}.json`;
      for (let i = 0; i < 300 && (this.dirty.has(file) || flightOf(this.link) || this.timer); i++) await new Promise((r) => setTimeout(r, 50));
      await this.chain;
      this.send({ t: 'done', id: ask.id });
    });
  }

  /** Writes one change the room applied (from any copy) here, keeping this copy's own on top. False when it cannot
   * follow: a revision went missing, and the whole project is asked for again. */
  private async applyRemote(m: Applied): Promise<boolean> {
    const l = this.link;
    // heard only while joined (a catchup's changes, or live)
    if (!this.shadow || !(l.s === 'catching' || l.s === 'idle' || l.s === 'uploading' || l.s === 'sending')) return false;
    if (m.rev <= this.rev) return true;
    if (m.rev !== this.rev + 1) {
      this.send({ t: 'resync' });
      return false;
    }
    const shadow = this.shadow;
    for (const c of m.changes) delete this.incoming[c.file];
    const flight = flightOf(l);
    // its answer: sent (an uploading one is not yet), named by this copy, with its number
    const answered = !!flight && l.s !== 'uploading' && m.by === this.you && m.seq === flight.seq;
    let took = false;
    await this.lock(() => {
      if (this.link !== l) return;
      took = true;
      const sent = flight?.changes ?? [];
      for (const f of this.stamps.changed(this.byDesign)) this.dirty.add(f); // else a write no operation said it made is overwritten
      const here = new Set([...this.dirty, ...sent.map((c) => c.file)]);
      const files = new Set([...here, ...m.changes.map((c) => c.file)]);
      // what changed here since this copy's change on its way was sent: an undo of it right after is a change too
      const [base, local] = [this.pick(here, sent), this.read(here)];
      if (m.by !== this.you) this.overs.heard(m.over, this.o.device, m.from?.device, shadow);
      applyAll(shadow, m.changes);
      this.rev = m.rev;
      const next = pickFiles(this.shadow!, files);
      if (answered) {
        this.link = move(this.link, l.s === 'catching' ? { s: 'catching' } : { s: 'idle' });
        this.dropped += m.dropped ?? 0;
      } else applyAll(next, sent);
      const mine = this.tsx.measure(base, local, here, next, sent);
      if (m.by !== this.you) this.overs.note(overlap(mine, m.changes, m.from?.device));
      // a change of this copy's to what another copy removed meanwhile cannot stay: dropped, and counted
      this.dropped += mine.length - applyAll(next, mine).length;
      // this copy's own change, answered, is already on disk and in its history: nothing to record
      this.writeLocal(files, next, m.by === this.you ? false : true, m.from);
      // changed here again since its change on its way: still changed, that change may yet land over it (Room.tla Noticed)
      for (const f of this.dirty) if (same(shadow[f], next[f]) && !mine.some((c) => c.file === f)) this.dirty.delete(f);
    });
    return took;
  }

  /** A copy of the room's files at these paths, with these changes on top. */
  private pick(files: Iterable<string>, on: Change[] = []): Files {
    const out: Files = {};
    for (const f of files) if (this.shadow![f] !== undefined) out[f] = structuredClone(this.shadow![f]);
    applyAll(out, on);
    return out;
  }

  /** The files on disk at these paths (absent ones left out; one still to come from the Hub as the cloud names it). */
  private read(files: Iterable<string>): Files {
    const out: Files = {};
    for (const f of files) {
      try {
        if (!syncedBytes(f)) this.tsx.load(out, f, path.join(this.dir, f), this.shadow?.[f]);
        else if (this.fetching.has(f)) out[f] = this.fetching.get(f);
        else if (this.away.has(f) && !fs.existsSync(path.join(this.dir, f))) out[f] = this.away.get(f);
        else out[f] = livePointer(this.dir, f, this.hashes, this.shadow?.[f]);
      } catch {}
    }
    return out;
  }

  /** Gets a file's bytes the room points at, outside the lock (it may take minutes), and puts them in place whole once
   * they are here and still the ones the room points at; then the change is recorded. */
  private fetch(f: string, want: Bytes, from: Origin | undefined | null): Promise<void> {
    const key = `${f}\0${want.$bytes.sha256}`;
    this.fetching.set(f, want);
    this.emit();
    const going = this.active.get(key);
    if (going) return going;
    const job = (async () => {
      let bytes: Uint8Array;
      try {
        bytes = await this.o.media!.fetch(f, want.$bytes, (done) => {
          this.received.set(f, done);
          this.emit();
        });
      } catch {
        // tried again in a while (a cut download resumes at the next chunk); meanwhile it stays on its way
        setTimeout(() => !this.stopped && same(this.fetching.get(f), want) && this.fetch(f, want, from), 10_000);
        return;
      }
      await new Promise<void>((done) =>
        this.queue(async () => {
          await this.lock(() => {
            if (!same(this.fetching.get(f), want) || !same(this.shadow?.[f], want)) return;
            const p = path.join(this.dir, f);
            fs.mkdirSync(path.dirname(p), { recursive: true });
            this.writing = true;
            try {
              fs.writeFileSync(`${p}.partial`, bytes);
              fs.renameSync(`${p}.partial`, p);
              // a file brought on demand changes nothing in the project: no commit
              if (from !== null) this.o.commit?.(from);
            } finally {
              this.writing = false;
            }
            this.fetching.delete(f);
            this.received.delete(f);
          });
          this.o.onRemote?.([f]);
          this.emit();
          done();
        }),
      );
    })();
    this.fetches.add(job);
    this.active.set(key, job);
    void job.finally(() => {
      this.fetches.delete(job);
      this.active.delete(key);
    });
    return job;
  }

  /** Gets a file a lazy copy left in the cloud (to play or export it); true once it is here. */
  async bring(rel: string): Promise<boolean> {
    const want = this.away.get(rel) ?? this.fetching.get(rel);
    if (want && this.o.media) {
      this.away.delete(rel);
      await this.fetch(rel, want, this.fetching.has(rel) ? undefined : null);
    }
    return fs.existsSync(path.join(this.dir, rel));
  }

  /** Lets a file go from this device, a lazy copy's (the web version, short of storage): only while its bytes here are
   * the very ones the room names, which the cloud has whole (sync.md#media-quota, MediaQuota.tla BEvicts), and nothing
   * here changed it since. Then it is left in the cloud as another device's file is, and brought again when played.
   * True when it went. */
  async evict(rel: string): Promise<boolean> {
    if (!this.o.media?.lazy || !this.shadow) return false;
    return this.lock(() => {
      const want = this.shadow?.[rel];
      const p = path.join(this.dir, rel);
      if (!isBytes(want) || this.dirty.has(rel) || this.fetching.has(rel) || !fs.existsSync(p)) return false;
      let here: { size: number; sha256: string };
      try {
        here = hashFile(p, rel, this.hashes, trySealOf(this.dir));
      } catch {
        return false;
      }
      if (here.size !== want.$bytes.size || here.sha256 !== want.$bytes.sha256) return false;
      this.away.set(rel, want);
      this.writing = true;
      try {
        fs.rmSync(p, { force: true });
      } finally {
        this.writing = false;
      }
      this.emit();
      return true;
    });
  }

  /** Makes these paths on disk what `want` says (absent: removed), touching only those that differ; one commit from `from` when `record`. */
  private writeLocal(files: Set<string>, want: Files, record: boolean, from?: Origin) {
    const have = this.read(files);
    if (this.o.share) want = keepView(have, want); // a view stays one: the room's moga.json is the owner's
    const wrote: string[] = [];
    this.writing = true;
    try {
      for (const f of files) {
        if (!this.carries(f) || same(have[f], want[f])) continue;
        if (!this.tsx.write(f, want[f])) continue; // a TSX file that does not parse: the person's bytes stay
        if (isBytes(have[f])) dropLater(this.dir, f); // a file still to come that the room changed: not that download
        const p = path.join(this.dir, f);
        if (isBytes(want[f])) {
          // bytes come from the Hub, not the room: fetched, then put in place; a lazy copy leaves them there until
          // asked, and drops the version it had (read back, it would be taken for a change here)
          if (this.o.media?.lazy) {
            this.away.set(f, want[f]);
            fs.rmSync(p, { force: true });
          } else this.fetch(f, want[f], from);
          continue;
        }
        if (want[f] === undefined) {
          this.fetching.delete(f);
          this.received.delete(f);
          this.away.delete(f);
          fs.rmSync(p, { force: true });
        } else {
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, formatFile(f, want[f]));
        }
        wrote.push(f);
      }
      if (wrote.length && record) this.o.commit?.(from);
    } finally {
      this.writing = false;
    }
    if (wrote.length) this.o.onRemote?.(wrote);
  }

  /** Every synced file of the project on disk. */
  private localPaths = () => livePaths(this.dir, (rel) => this.carries(rel));
}
