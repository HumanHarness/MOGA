// What was written in a project without MOGA (an editor, git, an agent's own tools), found by one look per open project
// for everything that has to know of it: the history, the preview's events and live sync
// (docs/decisions/shared-serve.md#watch; formal/shared-serve/Watch.tla). None of them reads the folder itself.
// Three things make it look: an operation that says it wrote (ops/write-signal.ts), the system's folder watcher, which
// may drop a notice and so only brings a look forward, and time (ops/live-stamps.ts lookPause), which misses nothing.
// What a look finds is taken once it has settled, under the project's lock: read once, recorded in the history, then
// given to the followers. A version that does not parse is recorded, marked, and given to nobody as a file to show.
import fs from 'node:fs';
import path from 'node:path';
import { ATOMIC_TEMP } from '../core/atomic-temp.ts';
import { log, logError } from '../core/log.ts';
import { jsonDocument, parseFile } from '../core/sync-patch.ts';
import { isTree, isTsxPath, printTree, type TsxTree } from '../core/tsx-tree.ts';
import { checkpoint, exclusiveAfter, hash, head, record, tracked } from './history.ts';
import { keeps } from './history-files.ts';
import { livePaths } from './live-files.ts';
import { lookPause, type SharedLooks, type Stamps, type Taken } from './live-stamps.ts';
import { unsound } from './live-tsx.ts';
import { turns } from './live-sync.ts';
import { observe, type Observation } from './memo.ts';
import { localParticipants, readFiles } from './presence.ts';
import { Project, viewOnly } from './project.ts';
import { onClosed } from './projects.ts';
import { halfCopy } from './rel.ts';
import { syncedBytes, syncedNow } from './sync-kinds.ts';
import { atomicWrites, writeFileAtomic } from './write-atomic.ts';
import { onWritten } from './write-signal.ts';

/** A changed file has settled when its stamp is the same this long apart (ms). */
export const SETTLE_MS = 150;
/** A set of changes that never comes to rest: after this long what has settled is taken (ms). */
export const SET_MS = 5000;
/** A git lock holds a taking back until this long after the last change, and at the most this long after the first. */
export const GIT_QUIET_MS = 10_000;
export const GIT_MAX_MS = 60_000;
/** Notices of one burst bring one look (ms). */
const NOTICE_MS = 60;
/** How often a set held by a git lock is looked at (ms). */
const GIT_LOOK_MS = 1000;

export type Follower = {
  taken?: (t: Taken) => void;
  /** The system's own notice of a path in the project, as it came: for what is not a project's document (out/). */
  notice?: (rel: string) => void;
  /** After each look made because it was time. */
  looked?: () => void;
};

type Waiting = {
  key: string;
  /** when this stamp was first seen */
  since: number;
  /** the timed looks that found this stamp */
  timed: number;
  /** its content's hash, for a file the history keeps; null: gone */
  hash?: string | null;
  broken?: boolean;
  /** changed while no serve looked */
  down?: true;
};
export type WatchOptions = {
  now?: () => number;
  /** whether to look on its own (time, the system's notices, operations): tests step it by hand without */
  follow?: boolean;
  /** who may still name what is written now as its own: then it is left for them to record */
  claimed?: () => boolean;
};

/** Names a person's or a program's half-made file has, never a project's: nothing takes them. */
const temporary = (rel: string) => ATOMIC_TEMP.test(rel) || rel.split('/').some((n) => /^\.(?!branches$)|^~|~$|\.(tmp|part|partial)$/i.test(n) || halfCopy(n));

/** Until an agent can say which files it wrote (#1790), what is written while a conversation's turn runs or an outside
 * agent is connected is left for its next operation or its turn's end to record as its own (ops/history.ts settle). */
const agentsHere = (dir: string) => {
  // an agent's own process says where it is in a file (ops/presence.ts), which only a Studio's stream has read otherwise
  readFiles(dir);
  return turns.running(dir) || localParticipants(dir).some((p) => p.id.startsWith('mcp-') && !p.chat && p.client !== 'cli' && p.state !== 'away');
};

export class ProjectWatch implements SharedLooks {
  readonly dir: string;
  private copies = 0;
  private readonly project: Project;
  private readonly now: () => number;
  private readonly claimed: () => boolean;
  private readonly followers = new Set<Follower>();
  private seen = new Map<string, Observation>();
  private readonly waiting = new Map<string, Waiting>();
  /** Given, and not recorded yet: an agent may still name it as its own. */
  private readonly owed = new Set<string>();
  /** Files this process put in place whole since the last look. */
  private readonly whole = new Set<string>();
  private first = 0;
  private last = 0;
  private took = 0;
  private gitSaid = false;
  /** The last taking failed (a full disk): tried again at the next timed look, not at every settling one. */
  private failed = false;
  private taking: Promise<void> | null = null;
  private unreadable = '';
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private soon: { at: number; timer: ReturnType<typeof setTimeout> } | undefined;
  private readonly ends: (() => void)[] = [];

  constructor(dir: string, o: WatchOptions = {}) {
    this.dir = path.resolve(dir);
    this.project = new Project(this.dir);
    this.now = o.now ?? Date.now;
    this.claimed = o.claimed ?? (() => agentsHere(this.dir));
    this.seen = this.observed();
    this.compare();
    if (o.follow !== false) this.follow();
  }

  /** Hears what is taken from here on; answers how to stop. */
  on(f: Follower): () => void {
    this.followers.add(f);
    return () => void this.followers.delete(f);
  }
  /** `on` for a live copy that syncs these files: a composition is then recorded in the bytes sync writes it in. */
  synced(taken: (t: Taken) => void): () => void {
    this.copies++;
    const off = this.on({ taken });
    return () => {
      this.copies--;
      off();
    };
  }
  /** Whether a file has changed and is not taken yet. */
  pending = (rel: string) => this.waiting.has(rel);

  /** This watch's stamps for a live copy of the files `carries` takes: the copy asks what changed since it last asked. */
  stamps = (carries: (rel: string) => boolean): Stamps => {
    let was = new Map<string, string>();
    const now = () => new Map([...this.seen].filter(([f]) => carries(f)).map(([f, s]) => [f, s.key]));
    let off = () => {};
    return {
      start: (look) => {
        off();
        this.look();
        was = now();
        off = this.on({ looked: look });
      },
      stop: () => off(),
      changed: (skip) => {
        this.look();
        const before = was;
        was = now();
        return [...[...was].filter(([f, k]) => before.get(f) !== k).map(([f]) => f), ...[...before.keys()].filter((f) => !was.has(f) && !skip(f))];
      },
      saw: (dir, files) => {
        for (const f of files) {
          const s = observe(path.join(dir, f), this.seen.get(f));
          this.see(f, s);
          if (s.key === '-') was.delete(f);
          else was.set(f, s.key);
          this.waiting.delete(f);
          this.owed.delete(f);
        }
        return files;
      },
    };
  };

  /** Looks at every file's stamp once, and takes what has settled. `timed`: the look time brought, not a notice. */
  look(timed = false): void {
    // a project being deleted, or on a disk that went away, is not one whose files were removed
    if (this.closed || !fs.existsSync(path.join(this.dir, 'moga.json'))) return;
    const now = this.now();
    const seen = this.observed();
    let newer = false;
    const changed = (f: string, key: string) => {
      newer = true;
      this.waiting.set(f, { key, since: now, timed: 0 });
    };
    for (const [f, s] of seen) if (this.seen.get(f)?.key !== s.key) changed(f, s.key);
    for (const f of this.seen.keys()) if (!seen.has(f)) changed(f, '-');
    this.seen = seen;
    if (newer) {
      this.first ||= now;
      this.last = now;
    }
    if (timed) {
      for (const w of this.waiting.values()) w.timed++;
      this.failed = false;
    }
    this.known();
    if (this.waiting.size) this.settle(now, newer);
    else this.first = 0;
    if (timed && !this.taking) this.settleOwed();
    this.whole.clear();
    this.again();
  }
  /** Resolves once what this watch is taking now is recorded and given. */
  async idle(): Promise<void> {
    while (this.taking) await this.taking;
  }

  stop() {
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.soon?.timer);
    for (const end of this.ends) end();
    this.followers.clear();
  }

  // ---- looking

  private wanted = (f: string) =>
    !temporary(f) && (syncedNow(f) || syncedBytes(f) || f.endsWith('.json') || f.startsWith('components/') || keeps(this.project, f));
  private observed() {
    const t = performance.now();
    const files = new Set(livePaths(this.dir, this.wanted));
    // the project's own tokens may lie in a folder of their own
    const tokens = this.project.config.tokens;
    const own = tokens && path.relative(this.dir, path.resolve(this.dir, tokens)).split(path.sep).join('/');
    if (own && !files.has(own) && keeps(this.project, own) && fs.existsSync(path.join(this.dir, own))) files.add(own);
    const m = new Map<string, Observation>();
    for (const f of files) {
      const s = observe(path.join(this.dir, f), this.seen.get(f));
      if (s.key !== '-') m.set(f, s);
    }
    this.took = performance.now() - t;
    return m;
  }
  private see(f: string, s: Observation) {
    if (s.key === '-') this.seen.delete(f);
    else this.seen.set(f, s);
  }

  /** What the files are against the history's last commit: what differs was changed while no serve looked. */
  private compare() {
    const last = head(this.project);
    if (viewOnly(this.project.config.view)) return;
    if (!last) return void this.take(() => void checkpoint(this.project));
    const now = this.now();
    const files = new Set([...tracked(this.project), ...Object.keys(last.tree)]);
    for (const f of files) {
      const h = this.hashNow(f);
      if (h === (last.tree[f] ?? null) || (h === null && !keeps(this.project, f)) || temporary(f)) continue;
      this.waiting.set(f, { key: this.seen.get(f)?.key ?? '-', since: now, timed: 0, hash: h, down: true });
      this.first = this.last = now;
    }
  }
  /** Whether a document on the disk does not parse. */
  private unsound(f: string, body = isTsxPath(f) || jsonDocument(f) ? this.read(f) : null) {
    const text = body?.toString('utf8');
    return text !== undefined && !!unsound(f, parseFile(f, text), text);
  }
  private hashNow(f: string): string | null {
    const b = this.read(f);
    return b && hash(b);
  }
  private read(f: string): Buffer | null {
    try {
      return fs.readFileSync(path.join(this.dir, f));
    } catch (e) {
      if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return null;
      throw e;
    }
  }

  /** Gives at once what needs no settling: a content an operation has committed already, a conversation, or a file this
   * process put in place whole that the history does not keep. */
  private known() {
    if (!this.waiting.size && !this.owed.size) return;
    const tree = head(this.project)?.tree ?? {};
    const files: string[] = [];
    const broken: string[] = [];
    for (const [f, w] of this.waiting) {
      if (keeps(this.project, f)) {
        if (w.hash === undefined) w.hash = this.hashNow(f);
        if (w.hash !== (tree[f] ?? null)) continue;
      } else if (!f.startsWith('chats/') && !this.whole.has(f)) continue;
      this.waiting.delete(f);
      this.owed.delete(f);
      // an operation records what it finds changed before it, whole or not (ops/history.ts around)
      (this.unsound(f) ? broken : files).push(f);
    }
    this.give({ files, broken });
  }

  /** Takes the waiting set when this look found nothing newer, or what has settled of it when it has waited too long. */
  private settle(now: number, newer: boolean) {
    if (this.taking || this.failed) return;
    const waited = now - this.first;
    if (fs.existsSync(path.join(this.dir, '.git', 'index.lock'))) {
      const quiet = now - this.last >= GIT_QUIET_MS;
      if (!quiet && waited < GIT_MAX_MS) return;
      if (quiet && !this.gitSaid) log('warn', 'watch.git_lock', { data: { waited } });
      this.gitSaid ||= quiet;
    } else {
      this.gitSaid = false;
      if (newer && waited < SET_MS) return;
    }
    const all = [...this.waiting];
    const ripe = all.filter(([, w]) => now - w.since >= SETTLE_MS && (!w.broken || w.timed >= 2));
    const resting = all.every(([, w]) => w.broken || now - w.since >= SETTLE_MS);
    if (!ripe.length || (!resting && waited < SET_MS)) return;
    this.take(() => this.record(ripe));
  }

  private take(fn: () => void) {
    const done = exclusiveAfter(this.dir, () => {
      if (!this.closed) fn();
    })
      // a full disk, a folder that may not be written: the files stay waiting
      .catch((e) => {
        this.failed = true;
        logError('watch.take', e);
      })
      .finally(() => {
        if (this.taking === done) this.taking = null;
        if (![...this.waiting.values()].some((w) => !w.broken)) this.first = 0;
        this.again();
      });
    this.taking = done;
  }

  /** Under the project's lock: reads each file once, records what it is, and gives it. */
  private record(list: [string, Waiting][]) {
    const view = !!viewOnly(this.project.config.view);
    const claimed = !view && this.claimed();
    const tree = head(this.project)?.tree ?? {};
    const only = new Map<string, Buffer | null>();
    const files: string[] = [];
    const broken: string[] = [];
    let down = true;
    for (const [f, w] of list) {
      // written again since the look, or taken meanwhile: another look's
      const at = path.join(this.dir, f);
      if (this.waiting.get(f) !== w || observe(at, this.seen.get(f)).key !== w.key) continue;
      const doc = isTsxPath(f) || jsonDocument(f);
      const kept = !view && keeps(this.project, f);
      let body = kept || doc ? this.read(f) : null;
      if (body && doc) {
        const text = body.toString('utf8');
        const v = parseFile(f, text);
        if (unsound(f, v, text)) {
          w.broken = true;
          if (w.timed < 2) continue;
          broken.push(f);
          log('warn', 'watch.broken', { data: { file: f } });
        } else if (this.copies && !view && isTree(v)) {
          // live sync writes a composition in its canonical bytes (ops/live-tsx.ts): recorded as those, one change
          const bytes = printTree(v as TsxTree);
          if (bytes !== text) {
            writeFileAtomic(at, bytes);
            body = Buffer.from(bytes);
            this.see(f, observe(at));
          }
        }
      }
      files.push(f);
      if (!kept) continue;
      if (claimed) this.owed.add(f);
      else {
        only.set(f, body);
        this.owed.delete(f);
        if ((body ? hash(body) : null) !== (tree[f] ?? null)) down &&= !!w.down;
      }
    }
    if (only.size) this.commit(only, broken, down);
    for (const f of files) this.waiting.delete(f);
    this.give({ files: files.filter((f) => !broken.includes(f)), broken });
  }
  private commit(only: Map<string, Buffer | null>, broken: string[], down = false) {
    record(
      this.project,
      {
        author: { kind: 'person' },
        op: 'outside',
        message: '在 MOGA 之外改的',
        ...(broken.some((f) => only.has(f)) ? { broken: broken.filter((f) => only.has(f)) } : {}),
        ...(down ? { down } : {}),
      },
      undefined,
      undefined,
      only,
    );
  }

  /** What was left for an agent to name, once none is here: recorded as made outside. */
  private settleOwed() {
    if (!this.owed.size || this.claimed()) return;
    this.take(() => {
      const only = new Map<string, Buffer | null>();
      const broken: string[] = [];
      for (const f of this.owed) {
        if (this.waiting.has(f)) continue; // written again: recorded once that settles
        const b = this.read(f);
        if (this.unsound(f, b)) broken.push(f);
        only.set(f, b);
      }
      this.commit(only, broken);
      this.owed.clear();
    });
  }

  private give(t: Taken) {
    if (!t.files.length && !t.broken.length) return;
    // after the look or the taking that found it: a follower may ask for a look of its own
    queueMicrotask(() => {
      for (const f of this.followers) f.taken?.(t);
    });
  }

  // ---- when to look

  private follow() {
    const next = () => {
      this.timer = setTimeout(() => {
        this.lookHeard(true);
        for (const f of this.followers) f.looked?.();
        next();
      }, lookPause(this.took));
      (this.timer as { unref?: () => void }).unref?.();
    };
    next();
    this.ends.push(onWritten(this.dir, () => this.lookHeard()));
    const root = this.dir + path.sep;
    const wrote = (file: string) => {
      const abs = path.resolve(file);
      if (!abs.startsWith(root)) return;
      const rel = abs.slice(root.length).split(path.sep).join('/');
      if (!this.wanted(rel)) return;
      this.whole.add(rel);
      this.sooner(0);
    };
    atomicWrites.add(wrote);
    this.ends.push(() => atomicWrites.delete(wrote));
    this.hearSystem();
    this.again();
  }
  /** The system's notices, which only bring a look forward: without them (no watches left on this computer) the timed
   * looks find the same. */
  private hearSystem() {
    let w: fs.FSWatcher;
    try {
      w = fs.watch(this.dir, { recursive: true }, (_, f) => {
        const rel = f?.replace(/\\/g, '/');
        if (rel) for (const x of this.followers) x.notice?.(rel);
        if (!rel || !/^(out|history|\.git|\.moga|node_modules)(\/|$)/.test(rel)) this.sooner(NOTICE_MS);
      });
    } catch (e) {
      return void logError('watch.system', e);
    }
    // On Linux the recursive watch lists each new folder itself, and one that is gone by then (another process's
    // footage stills, made in a .part folder and removed) is an error event: without a listener it ends the server.
    // What it no longer hears the timed looks find
    w.on('error', () => {});
    this.ends.push(() => w.close());
  }
  /** A look nobody asked for: a folder in the project that cannot be read now is said once, and looked at again. */
  private lookHeard(timed = false) {
    try {
      this.look(timed);
      this.unreadable = '';
    } catch (e) {
      const why = (e as Error).message;
      if (why !== this.unreadable) logError('watch.look', e);
      this.unreadable = why;
    }
  }
  /** Brings a look forward; one due before then stays. */
  private sooner(ms: number) {
    const at = Date.now() + ms;
    if (this.closed || (this.soon && this.soon.at <= at)) return;
    clearTimeout(this.soon?.timer);
    const timer = setTimeout(() => {
      this.soon = undefined;
      this.lookHeard();
    }, ms);
    (timer as { unref?: () => void }).unref?.();
    this.soon = { at, timer };
  }
  /** Files waiting to settle are looked at again; one that does not parse waits for the timed looks. */
  private again() {
    if (!this.ends.length || this.taking || this.failed || ![...this.waiting.values()].some((w) => !w.broken)) return;
    this.sooner(Math.max(fs.existsSync(path.join(this.dir, '.git', 'index.lock')) ? GIT_LOOK_MS : SETTLE_MS, this.took * 5));
  }
}

const open = new Map<string, { watch: ProjectWatch; users: number }>();
onClosed.add((_, dir) => {
  const k = path.resolve(dir);
  open.get(k)?.watch.stop();
  open.delete(k);
});
/** The one watch of an open project, made for its first user; `leave` is called once by each. */
export function watchProject(dir: string): { watch: ProjectWatch; leave: () => void } {
  const k = path.resolve(dir);
  let x = open.get(k);
  if (!x) open.set(k, (x = { watch: new ProjectWatch(k), users: 0 }));
  const mine = x;
  mine.users++;
  let left = false;
  return {
    watch: mine.watch,
    leave: () => {
      if (left) return;
      left = true;
      if (--mine.users) return;
      mine.watch.stop();
      if (open.get(k) === mine) open.delete(k);
    },
  };
}

/** Watches the host's open projects as they come and go, with or without a Studio window or a room. */
export function keepWatching(dirs: () => string[]): () => void {
  const kept = new Map<string, () => void>();
  /** projects that could not be read, said once and tried again */
  const refused = new Set<string>();
  const tick = () => {
    const now = new Set(dirs().map((d) => path.resolve(d)));
    for (const [d, leave] of kept)
      if (!now.has(d)) {
        leave();
        kept.delete(d);
      }
    for (const d of now)
      if (!kept.has(d) || !open.has(d)) {
        kept.get(d)?.();
        try {
          kept.set(d, watchProject(d).leave);
          refused.delete(d);
        } catch (e) {
          kept.delete(d);
          if (!refused.has(d)) logError('watch.open', e);
          refused.add(d);
        }
      }
  };
  const timer = setInterval(tick, 1000);
  (timer as { unref?: () => void }).unref?.();
  tick();
  return () => {
    clearInterval(timer);
    for (const leave of kept.values()) leave();
  };
}
