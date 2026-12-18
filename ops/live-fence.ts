// What a chat ask's run leaves when its lease ended before it did (sync.md#chats, formal/agent/Takeover.tla HomeWrite):
// the room took none of what it wrote after that, so the files it changed are kept aside on the home under
// .moga/fenced/<ask>/ (never synced), go back to the room's, and the conversation records that the request ran, the
// commits that landed under the lease, and that the rest was not written.
import fs from 'node:fs';
import path from 'node:path';
import { same, type Ask, type Files, type Landed, type LeaseWhy } from '../core/sync-patch.ts';
import * as history from './history.ts';

/** What a copy (ops/live-copy.ts) lends its fence: its turn of work and its lock, the files changed here (its dirty
 * set, stamps looked at), the room's files (shadow), reading and writing files, and telling of a file written. */
export type FenceCopy = {
  queue: (fn: () => Promise<void>) => void;
  lock: <T>(fn: () => T) => Promise<T>;
  changed: () => Set<string>;
  shadow: () => Files | undefined;
  read: (files: string[]) => Files;
  write: (files: string[], values: Files) => void;
  wrote: (rel: string, files: string[]) => void;
  theirs?: (chat: string, files: string[]) => Set<string>;
};

/** The runs of chat asks a copy set aside (SyncStatus.fenced), and setting one aside. */
export class Fences {
  readonly aside: { ask: string; chat: string; files: string[]; dir: string }[] = [];
  private dir: string;
  private copy: FenceCopy;
  constructor(dir: string, copy: FenceCopy) {
    this.dir = dir;
    this.copy = copy;
  }
  /** A run lost its lease: what it changed here meanwhile is kept aside, its files go back to the room's, and the
   * conversation says so; the person's own edits stay and sync as usual. In the copy's turn, under its lock. */
  set(ask: Ask, why: LeaseWhy, landed: Landed[]): Promise<void> {
    const c = this.copy;
    return new Promise<void>((resolve) =>
      c.queue(async () => {
        const out = await c.lock(() => {
          const shadow = c.shadow();
          if (!shadow) return null;
          const dirty = c.changed();
          const changed = [...dirty];
          const kept = setAside(this.dir, ask, shadow, c.read(changed), c.theirs?.(ask.chat, changed) ?? new Set());
          c.write(kept.files, kept.back);
          for (const f of kept.files) dirty.delete(f);
          return { ...kept, chat: noteFenced(this.dir, ask, why, landed, kept) };
        });
        if (out?.files.length) this.aside.push({ ask: ask.id, chat: ask.chat, files: out.files, dir: out.dir });
        if (out) c.wrote(out.chat, out.files);
        resolve();
      }),
    );
  }
}

/** What a run whose lease ended changed here, set aside: of the files changed here (local: as they are on disk), those
 * that differ from the room's (shadow) and are not a person's own edits (theirs: they sync as usual). Answers them,
 * with the room's values to write back over them. */
export function setAside(dir: string, ask: Ask, shadow: Files, local: Files, theirs: Set<string>): { dir: string; files: string[]; back: Files } {
  const kept = keepAside(
    dir,
    ask,
    Object.keys(local).filter((f) => !theirs.has(f) && !same(shadow[f], local[f])),
  );
  return { ...kept, back: Object.fromEntries(kept.files.map((f) => [f, shadow[f]])) };
}

/** Copies these project files (relative) aside for this ask; answers where (relative, with /) and which. */
export function keepAside(dir: string, ask: Ask, files: string[]): { dir: string; files: string[] } {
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
export function noteFenced(dir: string, ask: Ask, why: LeaseWhy, landed: Landed[], kept: { dir: string; files: string[] }): string {
  const rel = `chats/${ask.chat}.json`;
  const abs = path.join(dir, rel);
  let chat: { id: string; messages: Record<string, unknown>[] } = { id: ask.chat, messages: [] };
  try {
    chat = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {}
  chat.messages ??= [];
  if (!chat.messages.some((m) => m.id === ask.id)) chat.messages.push({ id: ask.id, role: 'user', text: String(ask.input.text ?? ''), at: ask.at });
  const [code, error] = FENCED[why];
  chat.messages.push({
    id: `${ask.id}-fenced`,
    role: 'agent',
    text: '',
    at: new Date().toISOString(),
    status: 'error',
    error: `this request ran, but ${error}: its result was not written`,
    code,
    ...(landed.length ? { commits: landed } : {}),
    ...(kept.files.length ? { kept } : {}),
  });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(chat, null, 2) + '\n');
  return rel;
}

/** Of these files changed while a chat ask runs here: those whose last change is an operation of someone else's (a
 * person in the Studio, another conversation), none of the run's since (LiveSyncOptions.theirs). An edit no operation
 * recorded (an agent's own file tools, an editor) is the run's: kept aside if its lease ends, never sent as a person's. */
export function theirEdits(project: { dir: string }, chat: string, files: string[]): Set<string> {
  const by = history.madeBy(project, files);
  const other = (c: history.Commit | null) => !!c && !c.synced && c.op !== 'outside' && c.op !== 'files' && c.author.by?.chat !== chat;
  return new Set(files.filter((f) => other(by.get(f) ?? null)));
}
