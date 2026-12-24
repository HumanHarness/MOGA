// Live sync for one copy (docs/decisions/sync.md). Measure changes against the room's shadow under
// the project lock. Until the room answers, keep unacknowledged edits on top (ops/live-link.ts).
import { LiveAsks } from './live-asks.ts';
import { ownCopy } from './live-owner.ts';
import { Fences } from './live-fence.ts';
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, diffFiles, formatFile, isBytes, same } from '../core/sync-patch.ts';
import type { Applied, Ask, Bytes, Change, Device, Files, FromRoom, Kept, Origin, Over, RoomPresence, ToRoom } from '../core/sync-patch.ts';
import { tsxIntent, followMove, retryMove, type Retry } from '../core/tsx-refactor.ts';
import { keepView, needsProjectFiles, syncedBytes, syncedNow } from './sync-kinds.ts';
import { keepLegacy, skipLegacyWrite } from './sync-source-kinds.ts';
import { TsxFiles } from './live-tsx.ts';
import type { Cached } from './cloud.ts';
import { FetchStamps, KeyWait, livePointer, sameOnDisk } from './live-sealed.ts';
import { dropLater } from './media-later.ts';
import { namesWithCopies, onTheWay } from './media-ids.ts';
import { fateOf, flightOf, move, refusedOf, stateOf, unsureOf, type Link } from './live-link.ts';
import { agreement, CopyKeep, resumeFiles, support } from './live-keep.ts';
import { KeepFailed } from './live-keep-error.ts';
import { TurnStream } from './live-turn.ts';
import type { LiveSyncOptions, Socket, SyncState, SyncStatus } from './live-options.ts';
import { LiveUndo } from './live-undo.ts';
import { besideThese, expecting, known, moveHere, Overlays } from './live-beside.ts';
import { landedAs, markFresh, type Names } from '../core/sync-beside.ts';
import { overlap, Overs } from './live-over.ts';
import { ANSWER_MS } from './live-answer.ts';
import { before, meet, stands, wholly } from './live-format.ts';
import { formatAfter, projectFormat } from '../core/format-version.ts';
import { branchHash } from '../core/branch-file.ts';
import { LiveBranches, SnapshotJoin, liveFile, livePaths, pickFiles, widen } from './live-files.ts';
import { uploadChanges } from './live-upload.ts';
import { FileStamps, type Stamps } from './live-stamps.ts';
import { Dropped } from './live-dropped.ts';
import { moving, refused, roomErrorCode, spaceFull, Writes } from './live-report.ts';
import { Arrived, Unread } from './live-unread.ts';
import { LiveSession } from './live-session.ts';
import { SyncSteps } from './live-steps.ts';
import * as lazy from './live-lazy.ts';

export type { Agreed, CopyRecord, LiveSyncOptions, MediaMover, Socket, SyncState, SyncStatus } from './live-options.ts';

export class LiveSync {
  readonly dir: string;
  readonly room: string;
  private o: LiveSyncOptions;
  /** The project as the room has it, at `rev`; null until the room first answered. */ private shadow: Files | null = null;
  /** The documents as this copy started, until it agreed on a project with the room: kept under what changes here. */ private base: Files | null = null;
  private snapshot = new SnapshotJoin();
  private rev = 0;
  /** This copy's id and numbers, kept across a restart where the host keeps them (live-keep.ts). */ private readonly kept: CopyKeep;
  private readonly branches = new LiveBranches();
  /** The link to the room: one change on its way at a time, so a change never lands after another copy's later one. */
  private link: Link = { s: 'connecting' };
  /** This copy's name in the room. */ private you = '';
  /** The room takes keyframes per prop (`@<prop>`, sync.md#keyframes), as its hello's answer said. */ private keys = false;
  /** Files written here since the room last agreed with them. */ private dirty = new Set<string>();
  /** Of those, the ones a write was seen in, not only measured again (live-report.ts) */ private writes = new Writes(this.dirty);
  /** True while this copy writes what the room sent, so those writes are not sent back. */ private writing = false;
  /** Everything this copy does with the files, one after another: what the room says, what is sent. */ private chain: Promise<void> = Promise.resolve();
  private readonly stamps: Stamps;
  /** a file gone from disk by design (a lazy copy's file left in the cloud, one still on its way), not removed here */ private byDesign = (f: string) =>
    this.away.has(f) || this.fetching.has(f);
  /** the room's `retry` answers in a row */ private refusals = 0;
  /** where this copy's time goes, in the log (live-steps.ts) */ private readonly steps: SyncSteps;
  private session?: LiveSession;
  private needState = false;
  private dropped = new Dropped(() => this.dir);
  /** TSX files: held while they do not parse, canonical bytes (live-tsx.ts) */ private readonly tsx = new TsxFiles((f, n) =>
    this.dropped.count(n, [f], this.rev),
  );
  /** values overwritten one way or the other (sync.md#offline) */ private overs = new Overs();
  /** Bytes files on their way here: the room's pointer for each, which reading the file answers meanwhile (so a file
   * not yet here is never taken for one removed here). */
  private fetching = new Map<string, Bytes>();
  private fetches = new Set<Promise<void>>();
  private active = new Map<string, Promise<void>>();
  private hashes: Record<string, Cached> = {};
  /** Media changed here that wait for the project's key (live-sealed.ts). */ private readonly key = new KeyWait((rel) => void this.o.media?.held?.(rel));
  /** What each file on its way was on disk when its fetch began (live-sealed.ts). */ private arriving = new FetchStamps();
  /** Bytes that arrived for a file that cannot be read now (live-unread.ts). */ private readonly arrived = new Arrived();
  /** Files here that cannot be read now (live-unread.ts). */ private readonly unread = new Unread(this.dirty, () => this.session && this.schedule());
  private uploading: SyncStatus['uploading'];
  private incoming: Record<string, { done: number; total: number; name?: string }> = {};
  private received = new Map<string, number>();
  /** Bytes files left in the cloud (a lazy copy): the room's pointer for each, which reading the file answers. */ private away = new Map<string, Bytes>();
  private undo: LiveUndo;
  private overlays = new Overlays();
  private full?: string;
  /** Why this copy only views (the room said so: 'read'), the plan's limit or taken over (moved); null when it edits. */
  private reading: { limit: number; moved?: true } | null = null;
  readonly asks: LiveAsks;
  private fences: Fences;
  private turns = new TurnStream();
  error?: string;
  /** the room's refusal as a code the Studio words (live-report.ts) */ private code: ReturnType<typeof roomErrorCode>;
  get state(): SyncState {
    return stateOf(this.link);
  }

  constructor(dir: string, room: string, o: LiveSyncOptions) {
    this.dir = dir;
    this.room = room;
    this.o = o;
    this.stamps = o.stamps?.((rel) => this.carries(rel)) ?? new FileStamps(() => [this.dir, this.localPaths()]);
    this.steps = new SyncSteps(room);
    // the files this copy brings in get ids no other copy can give (media-ids.ts)
    if (!o.share) namesWithCopies(dir);
    this.asks = new LiveAsks(o, {
      send: (m) => this.send(m),
      failed: (error) => this.queue(() => (this.state === 'live' ? this.receive({ t: 'error', error }) : undefined)),
      live: () => this.state === 'live' && this.reading === null && !o.share,
      pending: (file) => !!this.session?.gathering || this.dirty.has(file) || !!flightOf(this.link)?.changes.some((c) => c.file === file),
      finished: (done) => {
        this.poke();
        this.queue(done);
      },
      you: () => this.you,
      kept: () => this.kept,
      fence: (ask, why, landed, run) => this.fences.set(ask, why, landed, run),
    });
    this.unread.remove = (f) => this.writeLocal(new Set([f]), {}, false); // one the room removed, unchanged here: removed here too
    this.fences = new Fences(dir, {
      queue: (fn) => this.queue(fn),
      lock: (fn) => this.lock(fn),
      changed: () => (this.writes.touch(this.looked()), this.dirty),
      shadow: () => this.shadow ?? undefined,
      read: (files) => this.read(files, false),
      unread: (f) => this.unread.has(f) || this.tsx.held().includes(f),
      write: (files, values) => this.writeLocal(new Set(files), values, false, undefined, []),
      agree: (files) => files.forEach(this.writes.agree),
      wrote: (rel, files) => (this.noteWrite(path.join(dir, rel)), this.o.onRemote?.([rel, ...files]), this.emit()),
      theirs: o.theirs,
      persons: o.persons,
    });
    this.kept = new CopyKeep(dir, o.copy, o.keep);
    this.undo = new LiveUndo(dir, o.agreed?.undo);
    if (!o.share) this.branches.migrate(dir);
    if (o.agreed && !o.agreed.rev && !Object.keys(o.agreed.files).length) this.base = o.agreed.base ?? null;
    else if (o.agreed) {
      const { shadow, fetching, away, needState } = resumeFiles(dir, o.agreed, o.media?.lazy);
      this.shadow = o.share ? shadow : this.snapshot.resume(dir, room, shadow, o.agreed, (files) => this.read(files));
      this.snapshot.pending = new Set(o.agreed.recover);
      this.needState = needState || this.snapshot.upgrading;
      [this.fetching, this.arriving] = [fetching, new FetchStamps(o.agreed.fetchingOver)];
      [this.away, this.rev] = [away, o.agreed.rev];
      const sent = this.kept.restored?.changes.map((c) => c.file) ?? []; // made by it and gone here since: a removal
      for (const f of [...this.localPaths(), ...Object.keys(this.shadow), ...sent]) this.dirty.add(f);
    }
    if (!this.shadow) this.base ??= this.read(this.localPaths().filter((f) => (!syncedBytes(f) || needsProjectFiles(f)) && !branchHash(f)));
    // A first upload can be unsure too. A forgot answer must preserve it before replacing local files.
    if (this.kept.restored) this.link = { s: 'connecting', unsure: this.kept.restored };
  }
  private release?: () => void;
  start() {
    if (this.session) return this;
    if (this.o.keep) this.release ??= ownCopy(path.join(this.dir, '.moga', 'sync.lock'));
    // started again (paused after LINK_GIVE_UP_MS offline): what was written while stopped is measured, as after a restart
    if (this.link.s !== 'connecting' && this.shadow) for (const f of [...this.localPaths(), ...Object.keys(this.shadow)]) this.dirty.add(f);
    const session = new LiveSession(() => this.rejoin(), this.o.recheck);
    this.session = session;
    this.stamps.start(() => this.schedule());
    this.fences.start();
    // TSX read as trees first (the web version loads its parser); the files measured before the room is asked
    void this.tsx.ready().then(() => {
      if (this.session !== session) return;
      this.queue(async () => {
        await this.lock(() => this.session === session && this.measure());
        if (this.session === session) this.emit();
      });
      session.ready = true;
      this.open();
    });
    // files whose bytes were on their way when this copy stopped
    if (this.o.media) for (const [f, b] of this.fetching) this.fetch(f, b, undefined);
    return this;
  }
  stop() {
    if (!this.session) return;
    this.session = void this.session.stop();
    for (const part of [this.unread, this.stamps, this.key, this.fences, this.turns]) part.stop();
    for (const part of [this.active, this.received, this.arrived]) part.clear();
    this.release = void this.release?.();
    onTheWay.delete(path.resolve(this.dir));
    this.gone();
  }
  status(): SyncStatus {
    return {
      room: this.room,
      state: this.state,
      rev: this.rev,
      ...(this.shadow ? {} : { joining: true }),
      ...this.dropped.status(),
      ...(this.tsx.held().length ? { held: this.tsx.held(), heldWhy: this.tsx.heldWhy() } : {}),
      ...this.writes.waiting(this.link, this.tsx.held()),
      ...(this.overs.status(this.o.device) ? { over: this.overs.status(this.o.device) } : {}),
      ...(this.overs.list().length ? { kept: this.overs.list() } : {}),
      ...moving(this.uploading, this.incoming, this.fetching, this.received, this.away, this.full, this.key.files),
      ...refused(this.error ?? this.branches.error, this.error ? this.code : undefined, this.reading),
      ...(this.asks.legacy ? { asks: 'unleased' as const } : {}),
      ...(this.fences.aside.length ? { fenced: [...this.fences.aside] } : {}),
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
    if (!this.session || this.writing || this.o.share) return;
    const rel = path.relative(this.dir, abs).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return;
    this.schedule(); // anything heard (a lock, a commit): every file's stamp is looked at again before the next send
    this.writes.touchPath(rel, this.localPaths(), this.shadow, this.carries);
    const held = () => !!this.o.holds?.(rel);
    this.turns.note(rel, abs, held, (chat, messages) => this.send({ t: 'turn', chat, messages }));
  }

  ask(chat: string, home: Device, input: Record<string, unknown>): Ask {
    const ask = this.asks.ask(chat, home, input);
    this.emit();
    return ask;
  }

  stopTurn = (chat: string) => this.send({ t: 'stop', chat });

  /** The values the room keeps to put back (sync.md#offline): those named, or those status says (Overs.pick). */
  keptBack(id?: string | string[]): Kept[] {
    return this.overs.pick(id, this.o.device);
  }

  /** These kept values were written back here: said no more, and let go by the room with the next change; over: the
   * values putting them back overwrote, said with that change (the room keeps them in turn). */
  putBack(list: Kept[], over: Over[]) {
    this.overs.note(over, true);
    this.overs.putBack(list);
    this.emit();
  }

  /** The overwritten values to put back (the person asked), as changes to write here, except those a kept value puts
   * back (keys: file and path, as JSON); said no more after. */
  overBack(keys?: Set<string>): Change[] {
    const back = this.overs.restore(keys);
    this.emit();
    return back;
  }

  /** Sends what is held back once nothing holds it (a turn ended). */
  poke = () => void (this.dirty.size && this.schedule());
  private schedule() {
    this.session?.schedule(this.o.gather ?? 30, () => {
      if (!this.writing && !this.o.share) this.writes.touch(this.looked());
      this.queue(() => this.flush());
    });
  }
  private queue(fn: () => void | Promise<void>) {
    this.chain = this.chain
      .then(fn)
      .then(() => this.asks.advance())
      .catch((e) => (e instanceof KeepFailed ? this.receive({ t: 'error', error: e.message }) : undefined));
    return this.chain;
  }
  private lock<T>(fn: () => T): Promise<T> {
    return this.o.lock ? this.o.lock(fn) : Promise.resolve(fn());
  }

  /** Sends what changed here since the room last agreed: read under the project's lock, so only whole operations. */
  private async flush(retry?: Retry) {
    if (!this.shadow || this.link.s !== 'idle' || this.o.share) return;
    if (this.kept.interrupted) {
      if (!(await this.fences.recover(this.kept))) return;
      this.emit();
    }
    if (!this.dirty.size || this.link.s !== 'idle') return;
    const shadow = this.shadow;
    if (this.reading !== null) return; // a reader's changes wait until it edits again
    const measured = await this.lock(() => {
      let ready = [...this.dirty].filter((f) => !this.o.holds?.(f) && !this.fences.waits(f));
      // while an ask runs here: the person's own edits go first as theirs, outside its lease; the rest is the run's, under
      // it, or kept aside once the run ends when its lease is lost (live-fence.ts)
      const run = this.asks.runs();
      const theirs = run === undefined || !ready.length ? undefined : (this.o.theirs?.(run, ready) ?? new Set<string>());
      if (theirs?.size) ready = ready.filter((f) => theirs.has(f));
      else if (this.asks.fencing()) return;
      ready = wholly(shadow, this.dirty, ready, (f) => this.read(f));
      if (!ready.length) return;
      const local = this.read(ready);
      const edits = markFresh(diffFiles(shadow, local, ready, { keys: this.keys }), known(shadow));
      const all = this.key.hold(this.dir, edits, ready, shadow, () => this.session && this.schedule());
      for (const f of ready) if (same(shadow[f], local[f]) && !this.unread.held(f)) this.writes.agree(f);
      this.undo.observe(this.rev);
      const { changes, from: current } = this.kept.batch(all, this.o, this.snapshot.pending, run === undefined ? undefined : ready, shadow);
      const from = current?.commits.length ? current : (retryMove(shadow, changes, retry)?.from ?? current);
      const seen = this.writes.read(changes.map((c) => c.file)); // the writes this change carries (live-report.ts)
      return { theirs, changes, from, undo: this.undo.guard(changes, ready, all), tsx: tsxIntent(shadow, this.rev, changes, from), seen };
    });
    if (!measured) return;
    const { seen, theirs, ...out } = measured;
    if (!out.changes.length || this.link.s !== 'idle') return;
    const refactor = !out.undo && out.tsx?.into !== undefined ? { rev: out.tsx.rev, into: out.tsx.into, from: out.from } : undefined;
    // the run's lease, as it is while this change is measured (a lease ends only in this copy's turn of messages)
    const flight = await this.kept.next(out.changes, { format: projectFormat(shadow), rev: this.rev }, refactor, theirs?.size ? undefined : this.asks.lease());
    // the socket dropped meanwhile: never sent (the kept record says so: the room never applied that number)
    const s = this.session?.socket;
    if (this.link.s !== 'idle' || !s) return;
    const send = () => {
      const sending: Link = { s: 'sending', flight };
      this.link = move(this.link, sending);
      const still = () => this.link === sending && this.session?.socket === s;
      this.session?.watch.arm(this.o.answerMs ?? ANSWER_MS, still, () => (this.steps.timeout(flight.seq), this.lost(s, true)));
      this.writes.sent(seen); // pending again only once written again, a write since the read included
      const over = this.overs.take(out.changes, this.shadow!);
      const seed = this.base && !Object.keys(this.shadow!).length ? { seed: true as const } : {};
      this.send({
        t: 'change',
        seq: flight.seq,
        made: flight.made,
        ...out,
        ...seed,
        over: over.length ? over : undefined,
        settle: this.overs.settle(),
        lease: flight.lease,
      });
    };
    if (!out.changes.some((c) => 'value' in c && isBytes(c.value) && this.o.media)) return send();
    // a file's bytes go up to the Hub first, so no copy ever hears of a file it cannot fetch
    const up: Link = { s: 'uploading', flight };
    this.link = move(this.link, up);
    const failed = await uploadChanges(this.dir, out.changes, shadow, this.o.media!, {
      progress: (file, done, total) => {
        if ((this.link as Link) !== up) return;
        this.uploading = { file, done, total };
        this.send({ t: 'progress', file, done, total, ...(this.o.device ? { name: this.o.device.name } : {}) });
        this.emit();
      },
      done: () => (this.full = undefined),
    });
    this.uploading = undefined;
    if ((this.link as Link) !== up) return;
    if (failed) {
      // not sent: the file stays changed here and goes again later (a cut upload resumes at the next chunk)
      if (spaceFull(failed.error)) this.full = failed.file;
      this.link = move(this.link, { s: 'idle' });
      this.emit();
      this.session?.later(30_000, () => this.schedule());
      return;
    }
    // the socket dropped meanwhile: never sent, so nothing is unsure; the change is still on disk and measured again
    send();
  }
  private open() {
    const unsure = this.link.s === 'error' ? this.link.unsure : unsureOf(this.link);
    this.link = move(this.link, { s: 'connecting', ...(unsure ? { unsure } : {}) });
    const opening = this.link;
    this.emit();
    if (this.link !== opening) return;
    this.session?.open(
      this.o,
      () => this.send(this.kept.hello(this.o, this.shadow && !this.needState ? this.rev : undefined)),
      (fn) => this.queue(fn),
      (m) => (this.steps.in(m), this.receive(m)),
      (s) => this.lost(s),
    );
  }

  /** Asks the room again after it turned this copy away (live_sync_reconnect, or the backoff in live-rejoin.ts). */
  rejoin() {
    if (!this.session?.ready || this.link.s !== 'error') return;
    this.session.rejoining.clear();
    this.session.detach(true);
    this.open();
  }

  /** The socket is lost (close: let go here, the room having applied none of the change on its way, `retry`, or never
   * answered): offline, and hello again later; what is still changed here is sent then (its answer says what landed). */
  private lost(s: Socket, close = false) {
    if (this.session?.socket !== s) return;
    this.session.detach(close);
    if (!this.session || this.link.s === 'error') return;
    this.gone();
    this.session?.retryHello(this.refusals, () => this.open());
    this.emit();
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
  /** The files changed here not yet measured that differ from the room's are writes (live-report.ts). */
  private measure = () => void (this.shadow && !this.o.share && this.writes.measure(this.shadow, (f) => this.read(f), this.unread));
  private send(m: ToRoom) {
    if (m.t === 'change' || m.t === 'resync') Object.assign(m, support(this.o));
    if (m.t === 'change' && this.snapshot.pending.size) m.recover = [...this.snapshot.pending];
    if (this.session?.socket) this.steps.out(m);
    this.session?.socket?.send(JSON.stringify(m));
  }
  private emit() {
    this.steps.state(this.state);
    this.o.onState?.(this.status());
  }
  private agreed() {
    const a = this.shadow && agreement(this.o, this.rev, this.shadow, this.base, this.fetching, this.snapshot.pending, this.arriving.saved(this.fetching));
    if (a) this.o.onAgreed?.({ ...a, undo: this.undo.save() });
  }
  /** The files written here since the last look; bytes written over a file on its way end that fetch (live-sealed.ts). */
  private looked = () => [...this.arriving.ended(this.dir, this.fetching, this.received, this.hashes), ...this.stamps.changed(this.byDesign)];

  /** What the room said. */
  private async receive(m: FromRoom) {
    if (m.t === 'state' || m.t === 'catchup') {
      this.keys = m.keys === true;
      this.overs.joined(m.kept, m.rev);
    }
    if (m.t === 'read') {
      this.reading = m.limit === null ? null : { limit: m.limit, ...(m.moved ? { moved: m.moved } : {}) };
      this.emit();
      // editing again: what waited goes now
      if (m.limit === null) {
        this.asks.flush();
        await this.flush();
      }
      return;
    }
    if (m.t === 'error' && m.code === 'retry') {
      this.refusals++;
      if (this.session?.socket) this.lost(this.session.socket, true);
      return;
    }
    if (m.t === 'error' && m.code === 'read') {
      [this.error, this.code] = [m.error, undefined];
      this.emit();
      return;
    }
    if (m.t === 'error') {
      // the change on its way (or unsure since a drop) stays unsure, not written here: the hello's answer (last) says
      // whether it landed once this copy is let in again (formal/sync/Rejoin.tla Refused)
      this.link = move(this.link, refusedOf(this.link));
      this.error = m.error;
      this.code = roomErrorCode(m);
      // a member let go may be added back, and nothing tells this copy: it asks again, less and less often
      if (m.code === 'access') this.session?.rejoining.refused(this.session.socket);
      this.session?.detach(true);
      this.emit();
      return;
    }
    if (m.t === 'state') {
      const l = this.link;
      if (l.s === 'offline' || l.s === 'error') return;
      const { flight, forgot, inState, onWay, retry } = fateOf(l, m);
      const landing = this.overlays.of(flight, this.shadow);
      // one the room will not take as it is (its project is in another format now) is measured again with the rest
      const sent = inState || (onWay && stands(flight!, m.files, m.rev)) ? landing : [];
      if (inState) for (const c of sent) this.snapshot.pending.delete(c.file);
      let took = false;
      await this.lock(() => {
        if (this.link !== l) return;
        took = true;
        const lost = this.undo.restore(this.rev, inState ? flight : undefined, m);
        this.dropped.landed(m, flight?.seq, lost);
        this.you = m.you;
        // Without a saved base, startup read the pending upload itself as
        // the base. A different first upload would otherwise erase it.
        const unbased = !this.shadow && !this.o.agreed?.base && retry;
        if (flight && (forgot || unbased)) this.dropped.forgotten(flight.changes, m.files, m.rev);
        // The room's project with local edits since startup on top (formal/system, KeepBase).
        if (this.base && (m.rev > 0 || Object.keys(m.files).length) && !Object.keys(this.shadow ?? {}).length) {
          this.shadow = this.o.share ? this.base : this.snapshot.base(this.dir, this.room, this.base, m);
          for (const f of this.localPaths()) this.dirty.add(f);
        }
        if (this.snapshot.upgrading && this.shadow) this.shadow = this.snapshot.base(this.dir, this.room, this.shadow, m);
        if (!this.shadow) {
          this.shadow = {};
          for (const f of this.localPaths()) this.dirty.add(f);
        } else {
          // back after a gap (or a restart): what changed here is kept on top of the room's project as it is now; a change
          // on its way the room never applied is measured again from disk, so its files are changed here
          if (sent !== landing) this.writes.touch(landing.map((c) => c.file));
          this.writes.touch(this.looked()); // a write no operation said it made is a change here
          const here = new Set([...this.dirty, ...sent.map((c) => c.file)]);
          const files = new Set([...here, ...Object.keys(this.shadow), ...Object.keys(m.files)]);
          const base = pickFiles(this.shadow!, here, sent);
          const local = this.read(here, true, (f) => base[f] === this.shadow?.[f] && m.files[f] !== base[f]);
          let theirs = diffFiles(this.shadow, m.files, files);
          const was = known(this.shadow, sent);
          const project = this.shadow;
          this.shadow = m.files;
          const { overlay, names } = this.overlays.onTop(sent, onWay ? flight : undefined, m.files, this.dirty);
          let next = this.dropped.under(widen(pickFiles(m.files, files), files, m.files, overlay), flight?.seq ?? 0, this.undo, onWay ? overlay : [], m.rev);
          let edits = this.tsx.measure(base, local, here, next, sent);
          const met = this.meet({ was: project, base, local, now: m.files, next, edits, files });
          if (met) ({ edits, theirs, next } = met);
          else edits = this.dropped.moved(this.undo, base, m.files, edits, retry, this.rev);
          const { mine, moved } = besideThese(this.dir, edits, was, names, m.files, next, sent);
          expecting(this.dir, theirs, m.files);
          if (moved) this.renamed(l, [...overlay, ...mine]);
          this.overs.note(overlap(this.undo.ordinary(mine), theirs, undefined));
          // a change of this copy's to what another copy removed meanwhile cannot stay: dropped, counted, its file kept aside
          this.dropped.apply(widen(next, files, m.files, mine), mine, m.rev, met?.aside);
          this.writeLocal(files, next, true, undefined, theirs, lost);
        }
        this.rev = m.rev;
        this.needState = false;
        this.measure(); // joined for the first time, or with the files on disk taken as changed: which differ from the room's now
        if (!onWay && this.link === l) this.link = move(this.link, { s: 'idle' });
      });
      if (!took) return;
      this.kept.heard(m.last, m.fence);
      const joined = this.link;
      await this.kept.settle(joined);
      if (this.link !== joined) return;
      this.error = this.code = undefined;
      this.session?.rejoining.joined();
      if (l.s === 'connecting') this.asks.joined();
      this.emit();
      this.agreed();
      await this.flush(retry);
      return;
    }
    if (m.t === 'ask' || m.t === 'done' || m.t === 'turn' || m.t === 'taken' || m.t === 'checked' || m.t === 'lease') {
      if (m.t === 'turn' && m.by === this.you) return;
      this.asks.receive(m);
      if (m.t !== 'turn') this.emit();
      return;
    }
    if (m.t === 'fenced' || m.t === 'ignored') {
      // none of it applied: its files stay changed here. Its lease ended (fenced): kept aside once the run ends
      // (live-fence.ts). Its number was fenced already (ignored): sent again, numbered past the fence
      const l = this.link;
      const flight = flightOf(l);
      if (m.t === 'ignored') this.kept.heard(undefined, m.fence);
      if (l.s === 'sending' && flight?.seq === m.seq) {
        this.writes.touch(flight.changes.map((c) => c.file));
        this.link = move(this.link, { s: 'idle' });
        await this.kept.settle(this.link);
        if (m.t === 'ignored') this.schedule();
      }
      if (m.t === 'fenced') this.asks.fenced(m.id, m.why);
      return this.emit();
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
      if (!applied) this.writes.touch((l.unsure?.changes ?? []).map((c) => c.file));
      this.link = move(this.link, { s: 'catching', ...(applied ? { flight: l.unsure } : {}) });
      this.kept.heard(m.last, m.fence);
      await this.kept.settle(this.link);
      for (const a of m.applied) {
        if (!(await this.applyRemote(a, applied ? undefined : l.unsure))) return;
        await this.kept.settle(this.link);
      }
      if (this.link.s !== 'catching') return;
      if (this.rev !== m.rev) {
        this.send({ t: 'resync' });
        return;
      }
      this.link = move(this.link, { s: 'idle' });
      this.error = this.code = undefined;
      this.session?.rejoining.joined();
      this.asks.joined();
      this.emit();
      this.agreed();
      await this.flush(applied ? undefined : l.unsure);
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

  /** Writes one change the room applied (from any copy) here, keeping this copy's own on top. False when it cannot
   * follow: a revision went missing, and the whole project is asked for again. */
  private async applyRemote(m: Applied, retry?: Retry): Promise<boolean> {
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
      const onWay = this.overlays.of(flight, shadow);
      // one the room will not take after this (it changes the format, or this copy's change does) is measured again
      const lands = !flight || answered || stands(flight, { 'moga.json': { format: formatAfter(shadow, m.changes) } }, m.rev);
      const sent = lands ? onWay : [];
      if (!lands) this.writes.touch(onWay.map((c) => c.file));
      const was = known(shadow, sent, m.changes);
      const { reversed, lost } = this.undo.heard(this.rev, answered ? sent : [], flight?.changes, answered ? m.skipped : undefined);
      this.writes.touch(this.looked()); // else a write no operation said it made is overwritten
      const here = new Set([...this.dirty, ...sent.map((c) => c.file)]);
      const files = new Set([...here, ...m.changes.map((c) => c.file)]);
      // what changed here since this copy's change on its way was sent: an undo of it right after is a change too
      const base = pickFiles(this.shadow!, here, sent);
      const local = this.read(here, true, (f) => base[f] === shadow[f] && m.changes.some((c) => c.file === f));
      if (m.by !== this.you) this.overs.heard(m.over, this.o.device, m.from?.device, shadow);
      else if (answered) this.overs.answered(m.over, shadow);
      const project = before(shadow, m.changes, local);
      applyAll(shadow, m.changes, { published: true });
      this.rev = m.rev;
      this.overs.applied(m, this.o.device);
      let next = pickFiles(this.shadow!, files);
      let [names, overlay]: [Names, Change[]] = [answered ? landedAs(sent, shadow) : new Map(), []];
      if (answered) {
        if (flight?.lease) this.asks.landed(flight.lease, m);
        for (const c of sent) this.snapshot.pending.delete(c.file);
        this.link = move(this.link, l.s === 'catching' ? { s: 'catching' } : { s: 'idle' });
        this.dropped.answered(m, lost);
      } else if (flight && lands) {
        ({ overlay, names } = this.overlays.onTop(m.moved ? followMove(sent, m, this.undo.ordinary(sent)) : sent, flight, shadow, this.dirty));
        this.dropped.under(widen(next, files, shadow, overlay), flight.seq, this.undo, overlay, m.rev);
      }
      const measured = this.tsx.measure(base, local, here, next, sent);
      const met = project && this.meet({ was: project, base, local, now: shadow, next, edits: measured, files });
      if (met) next = met.next;
      const localEdits = met?.edits ?? this.dropped.moved(this.undo, base, shadow, measured, retry, this.rev);
      const edits = m.moved ? followMove(localEdits, m, this.undo.ordinary(localEdits)) : localEdits;
      const { mine, moved } = besideThese(this.dir, edits, was, names, shadow, next, answered ? sent : overlay);
      if (!answered) expecting(this.dir, m.changes, shadow);
      if (moved) this.renamed(l, [...overlay, ...mine]);
      const theirs = met?.theirs ?? m.changes;
      if (m.by !== this.you) this.overs.note(overlap(this.undo.ordinary(mine), theirs, m.from?.device));
      this.dropped.apply(widen(next, files, shadow, mine), mine, m.rev, met?.aside);
      // An answer dropping a reversal can restore a peer's value hidden by the pending write. Record it as remote.
      const peer = m.by !== this.you;
      this.writeLocal(files, next, peer || moved || (reversed && !!m.dropped), peer ? m.from : undefined, peer ? theirs : []);
      // changed here again since its change on its way: still changed, that change may yet land over it (Room.tla Noticed)
      for (const f of this.dirty) if (same(shadow[f], next[f]) && !mine.some((c) => c.file === f) && !this.unread.held(f)) this.writes.agree(f);
    });
    return took;
  }

  /** What changed here in the project's format (live-format.ts), its files changed here from now on. */
  private meet(s: Omit<Parameters<typeof meet>[0], 'paths' | 'read'>) {
    const met = meet({ ...s, paths: this.localPaths(), read: (files) => this.read(files) });
    if (met) this.writes.touch(met.edits.map((c) => c.file));
    return met;
  }

  /** This copy's files are under other names (changes): changed here, and an upload under the old ones is let go. */
  private renamed(l: Link, changes: Change[]) {
    this.writes.touch(changes.map((c) => c.file));
    if (l.s === 'uploading') this.link = move(this.link, { s: 'idle' });
  }

  /** The files on disk here (absent: left out; still to come: as the cloud names it; unreadable now: as `known` has it, live-unread.ts). */
  private read(files: Iterable<string>, repair = true, replaced?: (file: string) => boolean, known = this.shadow): Files {
    return this.unread.each(files, known, (out, f) => {
      const abs = this.carries(f) && liveFile(this.dir, f);
      if (!abs) {
        if (this.shadow?.[f] !== undefined) out[f] = this.shadow[f]; // unsupported here, keep the room's value
      } else if (branchHash(f)) this.branches.load(out, this.dir, f, repair ? this.shadow?.[f] : undefined);
      else if (!syncedBytes(f)) this.tsx.load(out, f, abs, this.shadow?.[f]);
      else if (this.fetching.has(f)) out[f] = this.fetching.get(f);
      else if (this.away.has(f) && !fs.existsSync(abs)) out[f] = this.away.get(f);
      else if (repair && keepLegacy(f, this.shadow?.[f], () => fs.readFileSync(abs), replaced)) out[f] = this.shadow![f];
      else out[f] = livePointer(this.dir, f, this.hashes, this.shadow?.[f], this.shadow ?? undefined);
    });
  }

  /** Gets a file's bytes the room points at, outside the lock (it may take minutes), and puts them in place whole once
   * they are here and still the ones the room points at; then the change is recorded. */
  private fetch(f: string, want: Bytes, from: Origin | undefined | null, over?: unknown, mine?: boolean): Promise<void> {
    const key = `${f}\0${want.$bytes.chunks.join()}`; // the same bytes sealed or plain are another fetch
    this.arriving.begin(this.dir, this.fetching, f, want, over, mine);
    this.arrived.sweep(this.fetching); // bytes kept for what this fetch takes over from
    this.emit();
    const going = this.active.get(key);
    if (going) return going;
    const session = this.session;
    const again = () => (this.arrived.sweep(this.fetching), this.session && same(this.fetching.get(f), want) && this.fetch(f, want, from));
    const later = (ms: number) => this.session === session && this.session?.later(ms, again)?.unref?.();
    const job = (async () => {
      // none: kept from a try before (Arrived), not fetched again; null: tried again soon (a cut download resumes)
      const progress = (done: number) => this.session === session && (this.received.set(f, done), this.emit());
      const to = liveFile(this.dir, f);
      if (!to) return;
      const bytes = await this.arrived.fetch(f, want, to, (into) => this.o.media!.fetch(f, want.$bytes, into, progress, () => this.session !== session));
      if (bytes === null) return void later(10_000);
      await this.queue(async () => {
        try {
          const placed = await this.lock(() => {
            if (this.session !== session) return false; // the bytes go: kept, they could lie beside the file while this process runs
            this.writes.touch(this.arriving.ended(this.dir, this.fetching, this.received, this.hashes)); // the person's bytes stay
            if (this.dirty.size) this.schedule(); // and go as any change here
            this.arrived.sweep(this.fetching);
            if (!same(this.fetching.get(f), want) || !same(this.shadow?.[f], want)) return;
            // unreadable now (being written?): nothing put over it; only this step is tried again, with the bytes kept
            if (this.arriving.unsure.has(f)) return void later(this.arrived.keep(f, want, bytes));
            const p = liveFile(this.dir, f);
            if (!p) return;
            this.writing = true;
            try {
              if (!this.arrived.put(f, want, p, bytes)) return void later(0); // the kept bytes went: fetched again
              // a file brought on demand changes nothing in the project: no commit
              if (from !== null) this.o.commit?.(from);
            } finally {
              this.writing = false;
            }
            for (const on of [this.fetching, this.received]) on.delete(f);
            this.stamps.saw(this.dir, [f]); // gone again before the next look is a change here
          });
          if (this.session !== session || placed === false) return;
          this.agreed(); // moved or deleted here next, it is not taken as still on its way after a restart
          this.o.onRemote?.([f]);
          this.emit();
        } catch {
          // not put in place (Windows refuses to replace a file another app holds): kept, tried again, the job settled
          if (this.session === session) later(this.arrived.keep(f, want, bytes));
        }
      }).finally(() => this.arrived.finish(bytes));
    })();
    this.fetches.add(job);
    this.active.set(key, job);
    void job.finally(() => {
      this.fetches.delete(job);
      if (this.active.get(key) === job) this.active.delete(key);
    });
    return job;
  }

  /** A lazy copy's file left in the cloud brought here (true once it is), or let go from here (live-lazy.ts). */
  bring = (rel: string) => lazy.bring(this.lazyFiles, rel);
  evict = (rel: string) => lazy.evict(this.lazyFiles, rel);
  private readonly lazyFiles: lazy.LazyHost = {
    copy: () => [this.dir, this.o.media, this.shadow] as const,
    maps: () => ({ away: this.away, fetching: this.fetching, dirty: this.dirty, hashes: this.hashes }),
    lock: (fn) => this.lock(fn),
    fetch: (rel, want, from) => this.fetch(rel, want, from),
    writing: (on) => void (this.writing = on),
    emit: () => this.emit(),
  };

  /** Makes these paths on disk what `want` says (absent: removed), touching only those that differ; one commit from `from` when `record`. */
  private writeLocal(files: Set<string>, want: Files, record: boolean, from?: Origin, theirs: Change[] = [], lost: Change[] = []) {
    // one that cannot be read now and may hold a change here is never written over: a document's change goes over the
    // room's once it can be read (as a held one's), and bytes are put in place only if it held none (FetchStamps)
    const kept = this.unread.mine(files);
    const rest = [...files].filter((f) => !kept.has(f));
    const have = this.read(rest, false, undefined, null);
    if (this.o.share) want = keepView(have, want); // a view stays one: the room's moga.json is the owner's
    const wrote: string[] = [];
    this.writing = true;
    try {
      const here = moveHere(this.dir, rest, have, want, (f) => this.fetching.has(f) || this.away.has(f), this.hashes);
      for (const f of here) for (const at of [this.fetching, this.away]) at.delete(f);
      wrote.push(...here);
      for (const f of files) {
        if (kept.has(f) && !syncedBytes(f) && !branchHash(f)) this.tsx.hold(f, kept.get(f), want[f]);
        else if (kept.has(f) && isBytes(want[f]) && !same(kept.get(f), want[f])) this.fetch(f, want[f], from, kept.get(f), true);
        if (kept.has(f)) continue;
        if (!this.carries(f) || same(have[f], want[f]) || sameOnDisk(this.dir, f, have, want, this.fetching) || skipLegacyWrite(f, want[f], have[f])) continue;
        if (branchHash(f)) {
          if (this.branches.write(this.dir, f, want[f])) wrote.push(f);
          continue;
        }
        if (!this.tsx.write(f, want[f])) continue; // a TSX file that does not parse: the person's bytes stay
        if (isBytes(have[f])) dropLater(this.dir, f); // a file still to come that the room changed: not that download
        const p = liveFile(this.dir, f);
        if (!p) continue;
        if (isBytes(want[f])) {
          // bytes come from the Hub, not the room: fetched, then put in place; a lazy copy leaves them there until
          // asked, and drops the version it had (read back, it would be taken for a change here)
          if (this.o.media?.lazy && !needsProjectFiles(f)) {
            this.away.set(f, want[f]);
            fs.rmSync(p, { force: true });
          } else this.fetch(f, want[f], from, have[f]);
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
      const superseded = this.undo.superseded(theirs, lost);
      if ((wrote.length || superseded) && record) this.o.commit?.(from, superseded);
    } finally {
      this.writing = false;
    }
    if (this.stamps.saw(this.dir, wrote).length) this.o.onRemote?.(wrote); // its own writes are not the person's
  }
  private localPaths = () => livePaths(this.dir, (rel) => this.carries(rel));
}
