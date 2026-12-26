// What a chat ask's run leaves when its lease ended before it did (sync.md#chats, formal/agent/Takeover.tla HomeWrite):
// the room took none of what it wrote after that, so the files it changed are kept aside on the home under
// .moga/fenced/<ask>/ (never synced), go back to the room's, and the conversation records that the request ran, the
// commits that landed under the lease, and that the rest was not written.
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, same, touches, type Ask, type Change as Patch, type Files, type Landed, type LeaseWhy } from '../core/sync-patch.ts';
import * as history from './history.ts';
import type { Attribution, Persons, Run, SyncStatus } from './live-options.ts';
import type { CopyKeep } from './live-keep.ts';
import { syncedBytes } from './sync-kinds.ts';
import { markReview, pendingReview } from './live-review.ts';
import { Unread } from './live-unread.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** What a copy (ops/live-copy.ts) lends its fence: its turn of work and its lock, the files changed here (its dirty
 * set, stamps looked at), the room's files (shadow), reading and writing files (`seen`: as they were read, live-late.ts), whether a file could not be read when
 * last read (live-unread.ts), the files that agree with the room's again (no longer changed nor waiting to be sent), and
 * telling of a file written. */
export type FenceCopy = {
  queue: (fn: () => Promise<void>) => void;
  lock: <T>(fn: () => T) => Promise<T>;
  changed: () => Set<string>;
  shadow: () => Files | undefined;
  read: (files: string[]) => Files;
  unread: (file: string) => boolean;
  write: (files: string[], values: Files, seen: Files) => void;
  agree: (files: string[]) => void;
  wrote: (rel: string, files: string[]) => void;
  theirs?: (run: Attribution, files: string[]) => Set<string>;
  persons?: (run: Attribution, files: string[]) => Persons;
};

/** The runs of chat asks a copy set aside (SyncStatus.fenced), and setting one aside. */
export class Fences {
  readonly aside: NonNullable<SyncStatus['fenced']> = [];
  private dir: string;
  private copy: FenceCopy;
  /** Files a run whose lease ended changed that could not be read when it was set aside: what they hold is not known,
   * so they are neither sent nor written over, and are set aside once they can be read (live-unread.ts). */
  private readonly later = new Set<string>();
  /** Whether f waits to be set aside: not sent meanwhile. */
  waits(f: string): boolean {
    return this.later.has(f);
  }
  /** The tries again waiting, each with its timer while the copy runs; a stopped copy writes nothing and keeps them
   * for when it starts again (the files they wait for are never sent meanwhile). */
  private readonly tries = new Map<() => void, ReturnType<typeof setTimeout> | undefined>();
  private stopped = false;
  constructor(dir: string, copy: FenceCopy) {
    this.dir = dir;
    this.copy = copy;
    this.aside.push(...pendingReview(dir));
  }
  stop() {
    this.stopped = true;
    for (const [again, timer] of this.tries) {
      clearTimeout(timer);
      this.tries.set(again, undefined);
    }
  }
  /** Started again, the tries waiting are queued at once: a fence put off by a stop (no ask runs any more, so nothing
   * else holds its files) takes its turn before the copy can join and send, never after its files went as the
   * person's. Started already: nothing to do, its timers run. */
  start() {
    if (!this.stopped) return;
    this.stopped = false;
    for (const again of this.tries.keys()) {
      this.tries.delete(again);
      again();
    }
  }
  /** Runs `again` in the copy's turn in a while (Unread.RETRY), once the copy runs. */
  private retry(again: () => void) {
    const timer = this.stopped ? undefined : setTimeout(() => (this.tries.delete(again), again()), Unread.RETRY);
    timer?.unref?.();
    this.tries.set(again, timer);
  }
  /** A new proc ends the old lease on hello. Reconcile against the joined
   * shadow before the first upload, even when the ask replay comes later.
   * The room alone says whether it waits again or needs confirmation. */
  async recover(record: CopyKeep) {
    const run = record.interrupted;
    if (!run) return true;
    const c = this.copy;
    const restored = await c.lock(() => {
      const shadow = c.shadow();
      if (this.stopped || !shadow) return false;
      // Other conversations have no history commits. They belong to their
      // own turns even if they changed while this home was offline.
      const chat = `chats/${run.chat}.json`;
      const dirty = [...c.changed()].filter((f) => !f.startsWith('chats/') || f === chat);
      const local = c.read(dirty);
      if (dirty.some(c.unread)) return false;
      const commits = afterMarker(this.dir, run.historyHead);
      const recovery: Attribution = { ...run, recovery: commits ?? [] };
      const theirs = (commits && c.theirs?.(recovery, dirty)) ?? new Set<string>();
      const before = run.filesAtEnd && new Set(run.filesAtEnd);
      const created = dirty.filter((f) => f !== chat && !(f in shadow) && f in local);
      const review = new Set<string>();
      // Absence in the completed inventory proves creation after the tools.
      // Otherwise require a recorded creation, even if an outside scan
      // attributed the current bytes to the person.
      const proven = independentCreations(
        this.dir,
        run,
        created.filter((f) => !before || before.has(f)),
      );
      for (const f of created) {
        if ((before && !before.has(f)) || proven.has(f)) theirs.add(f);
        else {
          theirs.delete(f);
          review.add(f);
        }
      }
      const turns = turnsOf(this.dir, run);
      if (turns) theirs.delete(chat);
      else theirs.add(chat); // the request never wrote a message here
      const aside = dirty.filter((f) => !theirs.has(f) && !same(local[f], shadow[f]));
      const restore = aside.filter((f) => !review.has(f));
      // For existing files replay the person's recorded patches only. Keep
      // the whole local version available even if a scan mixed both writers.
      const persons = c.persons?.(recovery, restore);
      const scanned = new Set((commits ?? []).filter(isScan).flatMap((c) => c.changes.map((x) => x.path)));
      for (const f of restore) if (f !== chat && f in local && (!commits || scanned.has(f) || persons?.missing?.has(f))) review.add(f);
      // Include deletions: a missing local file has no entry in read().
      for (const f of aside) if (!(f in local)) local[f] = undefined;
      const kept = setAside(this.dir, { id: run.ask }, shadow, local, theirs, persons);
      markReview(this.dir, run.ask, run.chat, [...review]);
      if (turns && kept.files.includes(chat)) kept.back[chat] = personalConversation(local[chat], shadow[chat], run, turns);
      c.write(kept.files, kept.back, local);
      c.agree(kept.files.filter((f) => same(kept.back[f], shadow[f])));
      if (kept.files.length) this.aside.push({ ask: run.ask, chat: run.chat, files: kept.files, dir: kept.dir, ...(review.size && { review: [...review] }) });
      return true;
    });
    if (restored) await record.endRun(run.ask);
    return restored;
  }
  /** A run lost its lease: what it changed here meanwhile is kept aside, its files go back to the room's (with the
   * person's edits to them since the run started), and the conversation says so; the person's own edits stay and sync
   * as usual. In the copy's turn, under its lock. */
  set(ask: Ask, why: LeaseWhy, landed: Landed[], run: Run): Promise<void> {
    // the turn's work settles this promise either way: a fence that throws rejects it, never leaves its caller waiting
    return new Promise<void>((resolve, reject) => this.copy.queue(() => this.fence(ask, why, landed, run).then(resolve, reject)));
  }
  /** only: the files that could not be read when this run was set aside before, set aside now if they can be. */
  private async fence(ask: Ask, why: LeaseWhy, landed: Landed[], run: Run, only?: string[]): Promise<void> {
    const c = this.copy;
    const out = await c.lock(() => {
      if (this.stopped) return 'stopped';
      const shadow = c.shadow();
      if (!shadow) return null;
      const dirty = c.changed();
      const changed = only ? only.filter((f) => dirty.has(f)) : [...dirty];
      const theirs = c.theirs?.(run, changed) ?? new Set<string>();
      const local = c.read(changed); // one that cannot be read reads as the room's: not set aside, nothing written
      for (const f of only ?? []) this.later.delete(f);
      const later = changed.filter((f) => !theirs.has(f) && c.unread(f));
      for (const f of later) this.later.add(f);
      const aside = changed.filter((f) => !theirs.has(f) && !same(shadow[f], local[f]));
      const persons = c.persons?.(run, aside);
      const kept = setAside(this.dir, ask, shadow, local, theirs, persons);
      const commits = afterMarker(this.dir, run.historyHead);
      const scanned = new Set(commits?.filter(unattributed).flatMap((c) => c.changes.map((x) => x.path)));
      const review = kept.files.filter((f) => !f.startsWith('chats/') && local[f] !== undefined && (!commits || scanned.has(f) || persons?.missing?.has(f)));
      markReview(this.dir, ask.id, ask.chat, review);
      c.write(kept.files, kept.back, local);
      // A restored file can still carry the person's edits. Keep those pending even after recording the write's stamp.
      c.agree(kept.files.filter((f) => same(kept.back[f], shadow[f])));
      const said = !only || kept.files.length;
      return { ...kept, later, review, chat: said ? noteFenced(this.dir, ask, why, landed, kept, local) : undefined };
    });
    // stopped meanwhile: nothing written, set aside once the copy starts again
    if (out === 'stopped') return this.retry(() => c.queue(() => this.fence(ask, why, landed, run, only)));
    if (out?.files.length) this.aside.push({ ask: ask.id, chat: ask.chat, files: out.files, dir: out.dir, ...(out.review.length && { review: out.review }) });
    if (out?.chat) c.wrote(out.chat, out.files);
    if (out?.later.length) this.retry(() => c.queue(() => this.fence(ask, why, landed, run, out.later)));
  }
}

// A clock adjustment cannot move an edit across the start of a turn.
// If the record predates the marker or history has a gap, do not infer
// ownership of a shared edit from whichever commits happened to survive.
function afterMarker(dir: string, head: string | null | undefined) {
  if (head === undefined) return;
  const commits = history.commitsAfter({ dir }, head);
  let parent = head;
  for (const commit of commits) {
    if (commit.parent !== parent) return;
    parent = commit.id;
  }
  if (!commits.length && head !== null && history.head({ dir })?.id !== head) return;
  return commits.filter((c) => !c.synced);
}

// Walk backwards from a commit matching the disk bytes to a recorded
// creation. A scan (outside/files/start), a missing link or the interrupted turn
// anywhere in that chain cannot establish an independent writer.
function independentCreations(dir: string, run: Run, files: string[]) {
  const proven = new Set<string>();
  if (!files.length) return proven;
  const own = runsOwn(dir, run);
  const current = history.madeBy({ dir }, files);
  const commits = history.latest({ dir }).reverse();
  for (const [file, last] of current) {
    if (!last) continue;
    let expected = last.tree[file];
    for (const commit of commits) {
      const change = commit.changes.find((c) => c.path === file);
      if (!change) continue;
      if (change.after !== expected || commit.synced || own(commit) || isScan(commit)) break;
      if (change.before === null) {
        proven.add(file);
        break;
      }
      expected = change.before;
    }
  }
  return proven;
}

// Restore the room's reply if it landed. Keep independent turns from this
// conversation, without carrying the interrupted engine session with them.
function personalConversation(local: unknown, agreed: unknown, run: Run, turns: Set<string>) {
  const messages = (value: unknown): unknown[] =>
    value && typeof value === 'object' && 'messages' in value && Array.isArray(value.messages) ? value.messages : [];
  const id = (m: unknown) => (m && typeof m === 'object' && 'id' in m && typeof m.id === 'string' ? m.id : undefined);
  const room = messages(agreed);
  const seen = new Set(room.map(id));
  const personal = messages(local).filter((m) => {
    const key = id(m);
    return key && key !== run.message && !turns.has(key) && !seen.has(key);
  });
  if (!personal.length && agreed) return agreed;
  const base = agreed && typeof agreed === 'object' ? agreed : { id: run.chat, ...chatSettings(local) };
  return { ...base, messages: [...room, ...personal] };
}

function chatSettings(value: unknown) {
  if (!value || typeof value !== 'object') return {};
  const settings = ['title', 'createdAt', 'home', 'engine', 'model', 'provider', 'mode', 'thinking', 'composition', 'orchestrator'];
  return Object.fromEntries(Object.entries(value).filter(([key]) => settings.includes(key)));
}

/** What a run whose lease ended changed here, set aside: of the files changed here (local: as they are on disk), those
 * that differ from the room's (shadow) and are not a person's own edits (theirs: they sync as usual). Answers them,
 * with the values to write back over them: the room's, with the person's edits to that file since the run started
 * (persons.edits) applied over it, so a file both changed keeps the person's part and loses only the run's. A whole
 * value the person set over the run's edit holds that edit too: it is never written back, the person's version of the
 * file is kept aside beside the run's, under person/ (persons.whole, answered as person). */
export function setAside(
  dir: string,
  ask: Pick<Ask, 'id'>,
  shadow: Files,
  local: Files,
  theirs: Set<string>,
  persons: Persons = { edits: new Map(), whole: new Map() },
): { dir: string; files: string[]; back: Files; person: string[] } {
  const kept = keepAside(
    dir,
    ask,
    Object.keys(local).filter((f) => !theirs.has(f) && !same(shadow[f], local[f])),
  );
  // a version whose object the history no longer has (pruned, or never copied here) is kept aside without it
  const person = kept.files.filter((f) => persons.whole.has(f) && fs.existsSync(persons.whole.get(f)!));
  for (const f of person) {
    const to = path.join(dir, kept.dir, 'person', f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(persons.whole.get(f)!, to);
  }
  const back = (f: string) => {
    const patches = persons.edits.get(f);
    if (!patches?.length) return shadow[f];
    const files: Files = { [f]: structuredClone(shadow[f]) };
    applyAll(files, patches);
    return files[f];
  };
  return { ...kept, back: Object.fromEntries(kept.files.map((f) => [f, back(f)])), person };
}

/** Copies these project files (relative) aside for this ask; answers where (relative, with /) and which. */
export function keepAside(dir: string, ask: Pick<Ask, 'id'>, files: string[]): { dir: string; files: string[] } {
  const aside = path.join('.moga', 'fenced', ask.id);
  for (const f of files) {
    const abs = path.join(dir, f);
    if (!fs.existsSync(abs)) continue;
    fs.mkdirSync(path.dirname(path.join(dir, aside, f)), { recursive: true });
    fs.copyFileSync(abs, path.join(dir, aside, f));
  }
  return { dir: aside.split(path.sep).join('/'), files };
}

/** Why a run's result was not written, by why its lease ended: the code the Studio words it by (core/error-code.ts),
 * and the reason in the English message. */
const FENCED: Record<LeaseWhy, [string, string]> = {
  access: ['ask/revoked', 'its sender may no longer edit the project'],
  cancelled: ['ask/cancelled', 'it was cancelled meanwhile'],
  gone: ['ask/cancelled', 'it was withdrawn meanwhile'],
  stale: ['ask/taken_over', 'another device took it over meanwhile'],
  unknown: ['ask/given_up', 'it was given up on while it ran'],
  home: ['ask/home_read', 'this device may no longer edit the project'],
};

/** Writes what happened into the ask's conversation (as the room has it, with the person's message when it is not
 * there); answers the conversation's file (relative). code: its words in the Studio (core/error-code.ts). */
export function noteFenced(
  dir: string,
  ask: Ask,
  why: LeaseWhy,
  landed: Landed[],
  kept: { dir: string; files: string[]; person?: string[] },
  local: Files = {},
): string {
  const rel = `chats/${ask.chat}.json`;
  const abs = path.join(dir, rel);
  let chat: { id: string; messages: Record<string, unknown>[] } = { id: ask.chat, messages: [] };
  try {
    chat = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    // A first turn can lose its lease before the room ever saw the conversation. A confirmed retry still needs
    // its engine and settings, but must not resume the discarded session or publish its messages.
    const first = local[rel];
    if (kept.files.includes(rel)) Object.assign(chat, chatSettings(first));
  }
  chat.messages ??= [];
  if (!chat.messages.some((m) => m.id === ask.id)) chat.messages.push({ id: ask.id, role: 'user', text: String(ask.input.text ?? ''), at: ask.at });
  const [code, error] = FENCED[why];
  // files set aside later (they could not be read at first) join what the message says was kept
  const was = chat.messages.find((m) => m.id === `${ask.id}-fenced`) as { kept?: { files: string[]; person?: string[] } } | undefined;
  if (was)
    kept = {
      ...kept,
      files: [...new Set([...(was.kept?.files ?? []), ...kept.files])],
      person: [...new Set([...(was.kept?.person ?? []), ...(kept.person ?? [])])],
    };
  if (was) chat.messages = chat.messages.filter((m) => m !== was);
  chat.messages.push({
    id: `${ask.id}-fenced`,
    role: 'agent',
    text: '',
    at: new Date().toISOString(),
    status: 'error',
    error: `this request ran, but ${error}: its result was not written`,
    code,
    ...(landed.length ? { commits: landed } : {}),
    ...(kept.files.length ? { kept: { dir: kept.dir, files: kept.files, ...(kept.person?.length ? { person: kept.person } : {}) } } : {}),
  });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  writeFileAtomic(abs, JSON.stringify(chat, null, 2) + '\n');
  return rel;
}

const isScan = (c: history.Commit) => ['outside', 'files', 'start'].includes(c.op);

// A scan without a turn can collect an uncommitted tool write just before a personal operation.
// After a crash even a different turn's scan may have collected the interrupted tool's files.
const unattributed = (c: history.Commit) => isScan(c) && !c.author.by;

/** Whether a commit is the run's, or cannot be separated from it. */
function runsOwn(dir: string, run: Attribution): (c: history.Commit) => boolean {
  const turns = turnsOf(dir, run);
  return (c) => (run.recovery ? isScan(c) : unattributed(c)) || (c.author.by?.chat === run.chat && (turns === null || turns.has(c.author.by.message)));
}

/** The turns that answered the run's message: the conversation's replies after it, up to the person's next message.
 * null when the conversation cannot be read or has no such message: then every turn of that conversation counts. */
function turnsOf(dir: string, run: Run): Set<string> | null {
  let messages: { id?: unknown; role?: unknown }[];
  try {
    messages = JSON.parse(fs.readFileSync(path.join(dir, 'chats', `${run.chat}.json`), 'utf8')).messages;
  } catch {
    return null;
  }
  const at = Array.isArray(messages) ? messages.findIndex((m) => m?.id === run.message && m.role === 'user') : -1;
  if (at < 0) return null;
  const out = new Set<string>();
  for (const m of messages.slice(at + 1)) {
    if (m?.role === 'user') break;
    if (m?.role === 'agent' && typeof m.id === 'string') out.add(m.id);
  }
  return out;
}

/** The commits made here since the run started that are not from another copy, oldest first. */
const since = (project: { dir: string }, run: Attribution) => run.recovery ?? afterMarker(project.dir, run.historyHead);

/** Of these files changed while a chat ask runs here: those whose last change is someone else's (runsOwn), that
 * nothing changed since, and that the run itself did not change since it started (LiveSyncOptions.theirs). An edit no
 * commit recorded yet (an agent's own file tools before its turn records them) is the run's, and so is a file both
 * changed: kept aside if its lease ends, the person's part written back over it (personsEdits), never sent as theirs. */
export function theirEdits(project: { dir: string }, run: Attribution, files: string[]): Set<string> {
  const own = runsOwn(project.dir, run);
  const commits = since(project, run);
  if (!commits) return new Set();
  const by = history.madeBy(project, files);
  const touched = new Set(commits.filter(own).flatMap((c) => c.changes.map((x) => x.path)));
  return new Set(
    files.filter((f) => {
      const c = by.get(f);
      return !!c && !c.synced && !touched.has(f);
    }),
  );
}

/** For each of these files, the edits of someone else's commits since the run started (runsOwn), oldest first: what is
 * written back over the room's version when the run is set aside (LiveSyncOptions.persons). A whole value (a text or
 * media file, a list without ids, anything set at once) set over a place the run had already changed holds the run's
 * edit: that edit, and any later one of the person's in the same place, is left out, and the file's version after the
 * person's last commit to it is answered in whole, to keep aside (none when that commit deleted it). A field set over
 * the run's is the person's alone. */
export function personsEdits(project: { dir: string }, run: Attribution, files: string[]): Persons {
  const own = runsOwn(project.dir, run);
  const edits = new Map<string, Patch[]>();
  const whole = new Map<string, string>();
  const missing = new Set<string>();
  const runs: Patch[] = [];
  const held: Patch[] = [];
  const patchesOf = (f: string, change: history.Change): Patch[] =>
    syncedBytes(f)
      ? [change.after ? { file: f, path: [], value: 'sha256-' + change.after } : { file: f, path: [], del: true }]
      : history.commitPatches(project.dir, change);
  for (const c of since(project, run) ?? []) {
    const mine = own(c);
    for (const change of c.changes) {
      const f = change.path;
      if (!files.includes(f) || missing.has(f)) continue;
      let patches: Patch[];
      try {
        patches = patchesOf(f, change);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
        // A pruned object breaks this file's patch chain. Preserve the disk
        // version for review and continue replaying independent files.
        missing.add(f);
        edits.delete(f);
        whole.delete(f);
        continue;
      }
      if (mine) {
        runs.push(...patches);
        continue;
      }
      for (const p of patches) {
        const over = held.some((h) => touches(h, p)) || (wholeValue(p) && runs.some((r) => touches(r, p)));
        if (over) held.push(p);
        else edits.set(f, [...(edits.get(f) ?? []), p]);
      }
      // the person's last version of it, or none when their last commit deleted it
      if (held.some((h) => h.file === f)) {
        if (change.after) whole.set(f, history.objectFile(project, change.after));
        else whole.delete(f);
      }
    }
  }
  return { edits, whole, missing };
}

/** A change that sets a value at once, whatever was inside it: a whole file, or a list or object set whole. */
const wholeValue = (p: Patch) => 'value' in p && (!p.path.length || (typeof p.value === 'object' && p.value !== null));
