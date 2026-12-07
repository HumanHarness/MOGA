// Claims (DP8): an assignment may own elements (the orchestrator gives them when it starts it), and while it is open
// no other assignment of the same orchestrator may change them, so two chats working at once never set the same
// field. The person, the CLI and a chat outside an orchestrator are never stopped. Read from the chats' own files.
import fs from 'node:fs';
import path from 'node:path';
import { viewOnly, type Project } from '../ops/project.ts';
import { readOnlyWhy } from '../ops/live-sync.ts';

type ChatFile = { id: string; title?: string; parent?: string; owns?: string[]; resolved?: string };

function chatsOf(p: Project): ChatFile[] {
  const d = path.join(p.dir, 'chats');
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).flatMap((f) => {
    if (!f.endsWith('.json')) return [];
    try {
      return [JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) as ChatFile];
    } catch {
      return [];
    }
  });
}

/** The element ids an operation's input names: element(s), layer(s), and the ids in a JSON Patch path. */
export function elementsNamed(input: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, key = '') => {
    if (typeof v === 'string') {
      if (key === 'element' || key === 'layer' || key === 'elements' || key === 'layers') out.add(v);
      // /elements/<id>/props/x: every step after "elements" that is not an index
      if (key === 'path' && v.startsWith('/')) {
        const s = v.split('/');
        s.forEach((x, k) => k > 0 && s[k - 1] === 'elements' && x !== '-' && !/^\d+$/.test(x) && out.add(x));
      }
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) walk(x, k === 'id' && (key === 'elements' || key === 'layers') ? 'element' : k);
  };
  walk(input);
  return [...out];
}

/** Why `chat` may not make this change, or undefined: an element it names is owned by another open assignment of the
 * same orchestrator. */
export function refused(p: Project, chat: string, input: unknown): string | undefined {
  const all = chatsOf(p);
  const me = all.find((c) => c.id === chat);
  if (!me?.parent) return undefined;
  const named = elementsNamed(input);
  if (!named.length) return undefined;
  const taken = named.flatMap((e) => {
    const owner = all.find((c) => c.id !== chat && c.parent === me.parent && !c.resolved && c.owns?.includes(e));
    return owner ? [`${e} (owned by "${owner.title ?? owner.id}")`] : [];
  });
  return taken.length
    ? `not yours to change: ${taken.join(', ')}. Another assignment works on it now; leave it and say so in your reply, so the orchestrator can hand it on. Nothing was changed`
    : undefined;
}

/** What a device past its plan's limit may still do on a live-synced project (live-sync.ts readOnlyWhy notes): take
 * notes and answer them, which write only its notes (core/sync-patch.ts isNoteFile). */
export const NOTE_OPERATIONS = new Set(['add_note', 'note', 'reply_note', 'review_note', 'resolve_note', 'set_note_status', 'mark_read', 'mark_example']);

/** A mutating operation's input, refused when it is made for a chat (by) and another open assignment of the same
 * orchestrator owns an element it names: the registry passes every mutating operation's input through it. */
export function checkClaims<T>(p: Project, by: { chat: string } | undefined, input: T, op?: string): T {
  // why the project may not change at all (live-sync.ts readOnlyWhy); a reader's notes still go through
  const ro = viewOnly(p.config.view) ? { why: viewOnly(p.config.view)!, notes: false } : readOnlyWhy(p.dir);
  const away = ro && !(ro.notes && op && NOTE_OPERATIONS.has(op)) ? ro.why : null;
  const taken = away ?? (by ? refused(p, by.chat, input) : undefined);
  if (taken) throw new Error(taken);
  return input;
}
