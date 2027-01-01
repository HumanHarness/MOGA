// The feedback inbox (docs/decisions/sync.md#inbox): a person and agents review one project at once, so each note and
// each reply says who wrote it (a person or an agent, whose account, which device, which program), and each reader
// keeps what they have read. What is new for a reader is every message on a note written by someone else after they
// last read it; whose move it is (`awaiting`) is derived from the last message, as WeftCut's tacks do (its ADR 0185).
// Delivery is pull: `inbox` answers what is new and then marks it read; an agent's edits over MCP carry how many notes
// wait for it (mcp/server.ts), so one that is editing while the person writes hears of it on its next edit.
//
// What each reader has read is `library/reads.json`, { <reader>: { <note id>: <time read> } }: it syncs per property
// like the rest of the library (ops/sync-kinds.ts), so two devices of one person agree, and two readers never undo
// each other's marks. It is no part of the version history: reading changes nothing in the film.
import { whereOfNote } from './where.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NoteReply, Who } from '../core/types.ts';
import { thisDevice } from './device.ts';
import { session } from './hub.ts';
import { asNote, hiddenFrom, lookIn, notesOf, notesOn, placed, readerKind, reasonOf, statusOf, worldIn } from './feedback.ts';
import type { Look } from '../core/feedback-targets.ts';
import type { World } from '../core/feedback-place.ts';
import { Library, type Example } from './library.ts';
import { matching } from './search-index.ts';
import type { Project } from './project.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { jsonText } from '../core/json-tables.ts';

/** Who calls an operation, as its context says (ops/context.ts Context): where from, and for an agent its program and
 * the MOGA chat it answers. */
export type Caller = { project: Project; surface?: string; client?: string; by?: { chat: string } };

/** Who is calling: an agent over MCP or the command line, else a person (the Studio, over HTTP). */
export function whoOf(ctx: Omit<Caller, 'project'>): Who {
  const kind = ctx.surface === 'mcp' || ctx.surface === 'cli' ? 'agent' : 'person';
  const s = session();
  const d = thisDevice();
  return {
    kind,
    ...(s?.user ? { user: { id: s.user.id, name: s.user.name } } : {}),
    device: { id: d.id, name: d.name },
    ...(kind === 'agent' && ctx.client ? { client: ctx.client } : {}),
    ...(kind === 'agent' && ctx.by?.chat ? { chat: ctx.by.chat } : {}),
  };
}

/**
 * The key a reader's reads are kept under. A person is their account (so their phone and their computer agree), or
 * this device when not signed in. An agent is the MOGA conversation it answers, else the program it runs in, so a
 * Claude Code session that starts again still knows what it read.
 */
export function readerOf(w: Who): string {
  if (w.kind === 'agent') return w.chat ? `agent:chat:${w.chat}` : w.client ? `agent:${w.client}` : 'agent';
  return w.user ? `user:${w.user.id}` : w.device ? `device:${w.device.id}` : 'person';
}

/** One message on a note: its opening, or a reply. */
export type Message = {
  at: string;
  kind: 'person' | 'agent';
  by?: Who;
  text: string;
  status?: NoteReply['status'];
  closeReason?: NoteReply['closeReason'];
  opening?: true;
};

/** A note's messages, the opening first. A record written before `by` was kept says only its side. */
export function messagesOf(e: Example): Message[] {
  const opening: Message = { at: e.createdAt, kind: e.by?.kind ?? sideOf(e.author), ...(e.by ? { by: e.by } : {}), text: e.note, opening: true };
  return [
    opening,
    ...(e.thread ?? []).map((r) => ({
      at: r.at,
      kind: r.by?.kind ?? r.author,
      ...(r.by ? { by: r.by } : {}),
      text: r.text,
      ...(r.closeReason ? { closeReason: r.closeReason } : {}),
      ...(r.status ? { status: r.status } : {}),
    })),
  ];
}
/** The side an author string names: notes said 'human' or a person's name, agents 'agent' or their program. */
const sideOf = (author: string): 'person' | 'agent' => (/agent|claude|codex|bot|deepseek|opencode/i.test(author) ? 'agent' : 'person');

/** Whether a reader wrote a message: the same reader key, or, for a message written before `by` was kept, the same side. */
const wrote = (m: Message, me: Who) => (m.by ? readerOf(m.by) === readerOf(me) : m.kind === me.kind);

/**
 * Whose move it is: the side that did not write last. None once it is closed: resolved by a person, or by an agent on
 * a note an agent opened. A fix an agent says it made waits for the person (review waiting).
 */
export function awaitingOf(e: Example): 'person' | 'agent' | null {
  if (e.review === 'waiting') return 'person';
  if (statusOf(e) === 'resolved') return null;
  const last = messagesOf(e).at(-1)!;
  return last.kind === 'person' ? 'agent' : 'person';
}

/** Still being worked on: open, or a fix waiting for the person's review. */
export const active = (e: Example) => statusOf(e) === 'open' || e.review === 'waiting';

type Reads = Record<string, Record<string, string>>;
const readsFile = (p: Project) => path.join(p.dir, 'library', 'reads.json');
export function readsOf(p: Project): Reads {
  try {
    return JSON.parse(fs.readFileSync(readsFile(p), 'utf8')) as Reads;
  } catch {
    return {};
  }
}

/** The messages on a note a reader has not read: written by someone else after they last read it. */
export function unreadOf(e: Example, me: Who, reads: Reads): Message[] {
  const seen = reads[readerOf(me)]?.[e.id];
  return messagesOf(e).filter((m) => !wrote(m, me) && (!seen || m.at > seen));
}

/**
 * Marks notes read by a reader now (or unread: their mark taken away). Writing on a note reads it, so a reply never
 * comes back to the one who wrote it as news.
 */
export function markRead(p: Project, me: Who, ids: string[], o: { unread?: boolean; at?: string } = {}): number {
  if (!ids.length) return 0;
  const reads = readsOf(p);
  const key = readerOf(me);
  const mine = { ...reads[key] };
  const at = o.at ?? new Date().toISOString();
  for (const id of ids) {
    if (o.unread) delete mine[id];
    else mine[id] = at;
  }
  reads[key] = mine;
  fs.mkdirSync(path.dirname(readsFile(p)), { recursive: true });
  writeFileAtomic(readsFile(p), jsonText('library/reads.json', reads));
  return ids.length;
}

/** A reply as it is kept: with its own id and who wrote it. */
export function reply(me: Who, text: string, o: { commit?: string; status?: NoteReply['status']; mentions?: string[] } = {}): NoteReply {
  const at = new Date().toISOString();
  return {
    id: 'r' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
    author: me.kind,
    by: me,
    text,
    ...(o.mentions?.length ? { mentions: [...new Set(o.mentions)] } : {}),
    at,
    ...(o.commit ? { commit: o.commit } : {}),
    ...(o.status ? { status: o.status } : {}),
  };
}

/**
 * A thread with an id on every reply. Replies written before ids were kept get one from their place and time, the same
 * on every copy, so the thread becomes an array live sync merges by id (core/sync-patch.ts) and two copies replying at
 * once both land.
 */
export function withIds(thread: NoteReply[] | undefined): NoteReply[] {
  return (thread ?? []).map((r, k) => (r.id ? r : { id: `r${k}-${(Date.parse(r.at) || 0).toString(36)}`, ...r }));
}

/** Who wrote something, as an agent reads it: the side, the person's name or the agent's program, and the device. */
export const whoWords = (w: Who) => [w.kind, w.kind === 'agent' ? w.client : w.user?.name, w.device?.name].filter(Boolean).join(' · ');

/** A message as a reader is shown it: when, which side, who exactly in a few words, what it said. */
function said(m: Message) {
  const who = m.by ? [m.by.kind === 'agent' ? m.by.client : m.by.user?.name, m.by.device?.name].filter(Boolean).join(' · ') : '';
  return {
    at: m.at,
    from: m.kind,
    ...(who ? { who } : {}),
    text: m.text,
    ...(m.closeReason ? { closeReason: m.closeReason } : {}),
    ...(m.status ? { status: m.status } : {}),
  };
}

/** How many notes the person wrote and has not handed over: an agent outside never reads one, only says they are there, as a
 * person who thinks they were sent waits for an answer. */
function keptIn(p: Project, at: { composition?: string; on?: string }, me: Who): { kept?: number } {
  const kept = readerKind(me) === 'outside' ? notesIn(p, at).filter((e) => e.held).length : 0;
  return kept ? { kept } : {};
}

/** Every piece of feedback in the project (or on one composition, or one library item `on`): comments and good or bad
 * marks on compositions, and comments on any other library item (ops/note-on.ts). */
function notesIn(p: Project, at: string | { composition?: string; on?: string } = {}, me?: Who): Example[] {
  const s = typeof at === 'string' ? { composition: at } : at;
  return new Library(p)
    .examples({ ...(s.composition ? { composition: s.composition } : {}), ...(s.on ? { on: s.on } : {}), all: true })
    .filter(
      (e) => (e.on ? !s.composition : !!e.composition && !s.on && e.scope !== 'asset' && e.scope !== 'reference') && !(me && hiddenFrom(e, readerKind(me))),
    );
}

/** Project-wide completion without reading the compositions or marking discussions read. */
export function listFeedbackTags(ctx: Caller): string[] {
  const tags = notesIn(ctx.project, undefined, whoOf(ctx)).flatMap((e) => e.tags ?? []);
  return [...new Set(tags)].sort();
}

/** The notes whose words (the note, its replies, who wrote them, what it is on) hold every one of q's, by the search
 * index (ops/search-index.ts). */
async function holding(p: Project, notes: Example[], q: string): Promise<Example[]> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return notes;
  const docs = notes.map((e) => ({
    key: e.id,
    fields: [
      e.note,
      ...(e.tags ?? []),
      ...(e.thread ?? []).map((r) => r.text),
      e.author,
      e.by?.user?.name ?? '',
      e.by?.client ?? '',
      e.composition ?? '',
      e.on ?? '',
      e.layer ?? '',
      ...(e.layers ?? []),
    ],
  }));
  const keys = await matching(
    `notes:${p.dir}`,
    docs,
    words.map((w) => [w]),
  );
  return notes.filter((e) => keys.has(e.id));
}

export type NoteQuery = {
  composition?: string;
  /** Only the comments on this library item (kind:name). */
  on?: string;
  status?: 'open' | 'resolved';
  reason?: Example['closeReason'];
  tag?: string;
  q?: string;
  unread?: boolean;
  awaiting?: 'person' | 'agent';
};

/** list_notes: every note, or one composition's, with whose move it is and how many of its messages the caller has not read. */
export async function listNotes(ctx: Caller, i: NoteQuery) {
  const me = whoOf(ctx);
  const reads = readsOf(ctx.project);
  let notes = notesIn(ctx.project, i, me);
  if (i.reason) notes = notes.filter((e) => reasonOf(e) === i.reason);
  if (i.tag !== undefined) notes = notes.filter((e) => e.tags?.includes(i.tag!.trim()));
  // each composition looked at once: its elements now, to read old records by and to place every note on it
  const at = new Map<string, { look: Look; world: World }>();
  const placedIn = (composition: string, e: Example) => {
    if (!at.has(composition)) at.set(composition, { look: lookIn(ctx.project, composition), world: worldIn(ctx.project, composition) });
    const { look, world } = at.get(composition)!;
    return placed(asNote(e, look), world);
  };
  if (i.q) notes = await holding(ctx.project, notes, i.q);
  return notes
    .map((e) => ({ e, unread: unreadOf(e, me, reads).length, awaiting: awaitingOf(e) }))
    .filter((x) => (!i.status || statusOf(x.e) === i.status) && (!i.unread || x.unread > 0) && (!i.awaiting || x.awaiting === i.awaiting))
    .map(({ e, awaiting, unread }) => {
      const { on, ...note } = e.composition && !e.on ? placedIn(e.composition, e) : asNote(e);
      return { ...note, ...(on ? { on } : { composition: e.composition! }), where: whereOfNote(ctx.project, e), awaiting, unread };
    });
}

/** How many notes still being worked on have something the caller has not read. */
export function unreadCount(ctx: Caller): number {
  const me = whoOf(ctx);
  const reads = readsOf(ctx.project);
  return notesIn(ctx.project, undefined, me).filter((e) => active(e) && unreadOf(e, me, reads).length > 0).length;
}

/**
 * The inbox: the notes with something the caller has not read (each with only what is new, and whose move it is),
 * newest first; then marks them read, unless peek. all: the past inbox too, every note matching, read or not, open or
 * closed, with its whole thread.
 */
export async function inbox(ctx: Caller, i: { composition?: string; on?: string; q?: string; all?: boolean; peek?: boolean; limit?: number }) {
  const me = whoOf(ctx);
  const reads = readsOf(ctx.project);
  let notes = notesIn(ctx.project, i, me);
  if (i.q) notes = await holding(ctx.project, notes, i.q);
  const rows = notes
    .map((e) => ({ e, news: unreadOf(e, me, reads), all: messagesOf(e) }))
    .filter((x) => i.all || (x.news.length > 0 && (active(x.e) || x.news.some((m) => m.status))))
    .sort((a, b) => (b.all.at(-1)!.at > a.all.at(-1)!.at ? 1 : -1));
  const limit = i.limit ?? 20;
  const shown = rows.slice(0, limit);
  const answer = {
    unread: rows.filter((x) => x.news.length).length,
    notes: shown.map(({ e, news, all }) => ({
      id: e.id,
      ...(e.on ? { on: e.on } : { composition: e.composition }),
      t: e.t ?? e.from ?? 0,
      ...(e.to !== undefined && e.to > (e.t ?? e.from ?? 0) ? { to: e.to } : {}),
      ...(e.layer ? { element: e.layer } : {}),
      ...(e.layers?.length ? { elements: e.layers } : {}),
      ...(e.track ? { track: e.track } : {}),
      ...(e.region ? { region: e.region } : {}),
      ...(e.inPage?.length ? { inPage: e.inPage } : {}),
      ...(e.mentions?.length ? { mentions: e.mentions } : {}),
      where: whereOfNote(ctx.project, e),
      note: said(all[0]!),
      status: statusOf(e),
      ...(reasonOf(e) ? { closeReason: reasonOf(e) } : {}),
      ...(e.tags?.length ? { tags: e.tags } : {}),
      ...(e.review ? { review: e.review } : {}),
      awaiting: awaitingOf(e),
      // what is new; the past inbox gives the whole thread
      ...(news.some((m) => m.opening) ? { fresh: true } : {}),
      ...(i.all ? { thread: all.slice(1).map(said), unread: news.length } : { new: news.filter((m) => !m.opening).map(said) }),
    })),
    ...(rows.length > limit ? { more: rows.length - limit } : {}),
    ...keptIn(ctx.project, i, me),
  };
  if (!i.peek)
    markRead(
      ctx.project,
      me,
      shown.filter((x) => x.news.length).map((x) => x.e.id),
    );
  return answer;
}

/** How many messages of each note on a composition (or a library item) the caller has not read, for the notes that have any. */
export function unreadOn(ctx: Caller, composition: string | { composition?: string; on?: string }): Map<string, number> {
  const me = whoOf(ctx);
  const reads = readsOf(ctx.project);
  return new Map(
    notesIn(ctx.project, composition)
      .map((e) => [e.id, unreadOf(e, me, reads).length] as const)
      .filter(([, k]) => k > 0),
  );
}

/**
 * wait_feedback: waits until there is feedback the caller has not read (a person's new note, a reply, a reopened fix),
 * at most `seconds` (default 50, under the 60 s many MCP clients allow a call; at most 600), checking each second,
 * then answers with the inbox as inbox does. Any client that calls tools can wait this way: none needs the server to
 * push to it. Progress while it waits, for a client that listens.
 */
export async function waitFeedback(
  ctx: Caller & { progress?: (p: { done: number; total: number | null; message: string }) => void },
  i: { composition?: string; on?: string; seconds?: number; limit?: number },
  read: () => Promise<Awaited<ReturnType<typeof inbox>>>,
) {
  const seconds = Math.min(Math.max(i.seconds ?? 50, 1), 600);
  const start = Date.now();
  const me = whoOf(ctx);
  const key = `${readerOf(me)}:${process.pid}`;
  try {
    for (let n = 0; ; n++) {
      // the Studio shows that an agent is waiting, so the person's batch goes to it (feedbackState)
      if (n % 10 === 0) setWaiting(ctx.project, key, { ...(me.client ? { client: me.client } : {}), until: new Date(Date.now() + WAIT_FRESH).toISOString() });
      const waited = Math.round((Date.now() - start) / 1000);
      const peek = await inbox(ctx, { ...(i.composition ? { composition: i.composition } : {}), ...(i.on ? { on: i.on } : {}), peek: true, limit: 1 });
      if (peek.notes.length) return { waited, ...(await read()) };
      if (Date.now() - start >= seconds * 1000) return { waited, unread: 0, notes: [], timeout: true, ...keptIn(ctx.project, i, me) };
      ctx.progress?.({ done: waited, total: seconds, message: 'waiting for feedback' });
      await new Promise((ok) => setTimeout(ok, 1000));
    }
  } finally {
    // a client calls again at once after an answer: keep it shown as waiting a moment longer than the gap
    setWaiting(ctx.project, key, { ...(me.client ? { client: me.client } : {}), until: new Date(Date.now() + WAIT_GAP).toISOString() });
  }
}

/** How long a waiting agent stays shown after its last word (wait_feedback refreshes it every 10 s), and after an answer. */
const WAIT_FRESH = 15_000;
const WAIT_GAP = 5_000;
/** The agents waiting in wait_feedback on this computer, { <reader>:<pid>: { client, until } }: `library/waiting.json`,
 * never synced (ops/sync-kinds.ts). A file, as `moga mcp` runs in a process of its own. */
type Waiting = Record<string, { client?: string; until: string }>;
const waitingFile = (p: Project) => path.join(p.dir, 'library', 'waiting.json');
function waitingOf(p: Project): Waiting {
  try {
    return JSON.parse(fs.readFileSync(waitingFile(p), 'utf8')) as Waiting;
  } catch {
    return {};
  }
}
function setWaiting(p: Project, key: string, v: Waiting[string]) {
  const now = new Date().toISOString();
  const all = Object.fromEntries(Object.entries({ ...waitingOf(p), [key]: v }).filter(([, w]) => w.until > now));
  fs.mkdirSync(path.dirname(waitingFile(p)), { recursive: true });
  writeFileAtomic(waitingFile(p), JSON.stringify(all, null, 2) + '\n');
}

/**
 * What the Studio's 交给 Agent shows (feedback_state): the agents waiting for feedback now, and which of the person's
 * notes on a composition (handed over, no longer held) some agent has read.
 */
export function feedbackState(p: Project, composition: string | { composition?: string; on?: string }) {
  const now = new Date().toISOString();
  const waiting = Object.values(waitingOf(p))
    .filter((w) => w.until > now)
    .map((w) => (w.client ? { client: w.client } : {}));
  const reads = readsOf(p);
  const agents = Object.entries(reads).filter(([k]) => k.startsWith('agent'));
  const read = notesIn(p, composition)
    .filter((e) => !e.held && agents.some(([, r]) => r[e.id] && r[e.id] >= e.createdAt))
    .map((e) => e.id);
  return { waiting, read };
}

/** Who reads feedback in this call. */
export const readerFor = (ctx: Omit<Caller, 'project'>) => readerKind(whoOf(ctx));
/** A composition's notes as the caller may see them: an agent none a person still holds for a batch. */
export const notesFor = (ctx: Caller, composition: string) => notesOf(ctx.project, composition, readerFor(ctx));
/** A library item's comments (on, kind:name) as the caller may see them, each with how many of its messages the caller
 * has not read, when any: what a timeline of an asset or a reference video carries. */
export const notesOnFor = (ctx: Caller, on: string) => withUnread(unreadOn(ctx, { on }), notesOn(ctx.project, on, readerKind(whoOf(ctx))));
/** Each note with how many of its messages the caller has not read, when any. */
export const withUnread = <N extends { id: string }>(unread: Map<string, number>, notes: N[]) =>
  notes.map((n) => (unread.has(n.id) ? { ...n, unread: unread.get(n.id)! } : n));

export function unreadFeedback(ctx: Caller, composition: string) {
  return [...unreadOn(ctx, composition).keys()].slice(0, 8).map((id) => 'feedback:' + id);
}
