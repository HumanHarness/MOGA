// What a room takes from a copy (room.ts): a change, where it came from and what it set over newer values, each checked
// for the shape the room keeps; and, for a copy from before keyframes changed alone, changes it can apply.
import { branchHash } from '../core/branch-file.ts';
import { formatAfter, type Made } from '../core/format-version.ts';
import { hex } from './base.ts';
import { projectSource, sourceGroup, unread, unsupported, syncKind, UPGRADE } from '../ops/sync-kinds.ts';
import {
  byProp,
  isBytes,
  type Applied,
  type ProjectSupport,
  type ToRoom,
  type Change,
  type Files,
  type FromRoom,
  type Origin,
  type Over,
} from '../core/sync-patch.ts';
import { undoConflict } from '../ops/live-over.ts';
import { LOG } from './room-store.ts';

export const incompatible = (changes: Change[], copy: ProjectSupport) =>
  changes.some((c) => unsupported(c.file, copy)) || unread(formatAfter({}, changes), copy);

/** What a change says it was measured from, checked. */
export function madeOf(v: unknown): Made | undefined {
  const m = v as Partial<Made> | null | undefined;
  return typeof m?.format === 'string' && Number.isSafeInteger(m.rev) ? { format: m.format, rev: m.rev! } : undefined;
}

export function validUndo(m: Extract<ToRoom, { t: 'change' }>, current: number) {
  if (m.undo === undefined) return true;
  if (!m.undo) return false;
  const { rev, indexes } = m.undo;
  return (
    Number.isSafeInteger(rev) &&
    rev >= 0 &&
    rev <= current &&
    Array.isArray(indexes) &&
    indexes.length <= m.changes.length &&
    indexes.every((i) => Number.isSafeInteger(i) && i >= 0 && i < m.changes.length)
  );
}

/** Even before a reconnect, keep an older copy's JSON intact when another one converts the project. */
export function forProject(msg: FromRoom, copy: ProjectSupport): FromRoom {
  return msg.t === 'applied' && incompatible(msg.changes, copy) ? UPGRADE : msg;
}

/** Two snapshots may attempt recovery at once. A later one can still supply another folder,
 * but cannot overwrite files already recovered or restore a deleted file. */
export function recoverable(changes: Change[], recover: string[] | undefined, dependencies: boolean, sources: Set<string>) {
  if (!Array.isArray(recover)) return changes;
  const repair = new Set(recover);
  return changes.filter(({ file }) => {
    if (!repair.has(file)) return true;
    const group = sourceGroup(file);
    return group ? !sources.has(group) : !dependencies;
  });
}

/** A path the room keeps: relative, inside the project, no `..`. */
export const PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\0]{1,300}$/;

/** Changes a copy from before can apply: each that names a prop-keyed array's items (`@<prop>`) becomes the whole array
 * as the room's files have it now (just after them), or its removal; the same array said once. */
export function legacyChanges(changes: Change[], files: Files): Change[] {
  const out: Change[] = [];
  const said = new Set<string>();
  for (const c of changes) {
    if (!byProp(c)) {
      out.push(c);
      continue;
    }
    const at = c.path.findIndex((s) => s.startsWith('@'));
    const path = at < 0 ? c.path : c.path.slice(0, at);
    const key = JSON.stringify([c.file, path]);
    if (said.has(key)) continue;
    said.add(key);
    const value = valueAt(files[c.file], path);
    out.push(value === undefined ? { file: c.file, path, del: true } : { file: c.file, path, value: structuredClone(value) });
  }
  return out;
}
/** The value at path in a file (`#<id>` an item of an id-keyed array). */
function valueAt(v: unknown, path: string[]): unknown {
  for (const s of path) {
    if (Array.isArray(v) && s.startsWith('#')) v = v.find((x) => x && typeof x === 'object' && (x as { id?: unknown }).id === s.slice(1));
    else if (v && typeof v === 'object' && !Array.isArray(v)) v = (v as Record<string, unknown>)[s];
    else return undefined;
  }
  return v;
}

/** A change's origin as a copy sent it, when it has the shape of one (at most 50 commits). */
export function origin(v: unknown): Origin | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Origin;
  if (!o.device || typeof o.device.id !== 'string' || typeof o.device.name !== 'string' || !Array.isArray(o.commits)) return undefined;
  const commits = o.commits
    .filter((c) => c && typeof c.op === 'string' && typeof c.message === 'string' && c.author && (c.author.kind === 'agent' || c.author.kind === 'person'))
    .slice(-50);
  return { device: { id: o.device.id.slice(0, 64), name: o.device.name.slice(0, 80) }, commits };
}

// Immutable branch objects can only be added whole, never edited by property, removed or put at another hash.
export async function validChanges(changes: Change[]): Promise<boolean> {
  if (!Array.isArray(changes) || !changes.every(valid)) return false;
  for (const c of changes) {
    // A partial edit of a binary pointer or stylesheet can corrupt the whole file.
    if (projectSource(c.file)) {
      const read = syncKind(c.file)!.read;
      if (read === 'bytes' || read === 'text') {
        if (c.path.length || 'order' in c) return false;
        if ('value' in c && (read === 'bytes' ? !isBytes(c.value) : typeof c.value !== 'string')) return false;
      }
    } else if (/^(fonts|pages|styles)\//.test(c.file)) return false;
    if (!c.file.startsWith('.branches/')) continue;
    if (c.path.length || 'del' in c || 'order' in c || typeof c.value !== 'string' || branchHash(c.file) !== (await hex(c.value))) return false;
  }
  return true;
}

export function valid(c: unknown): c is Change {
  if (!c || typeof c !== 'object') return false;
  const x = c as Record<string, unknown>;
  if (typeof x.file !== 'string' || !PATH.test(x.file)) return false;
  if (!Array.isArray(x.path) || !x.path.every((s) => typeof s === 'string')) return false;
  return 'value' in x || x.del === true || (Array.isArray(x.order) && x.order.every((s) => typeof s === 'string'));
}

/** The values a change says it set over newer ones (sync.md#offline), checked and passed on as said; at most 500. */
export function overs(v: unknown): Over[] | undefined {
  if (!Array.isArray(v) || !v.length) return undefined;
  const ok = v.filter(
    (o): o is Over =>
      !!o &&
      typeof o === 'object' &&
      typeof o.file === 'string' &&
      PATH.test(o.file) &&
      Array.isArray(o.path) &&
      o.path.every((s: unknown) => typeof s === 'string'),
  );
  return ok.slice(0, 500).map((o) => ({
    file: o.file,
    path: o.path,
    ...(o.base !== undefined && JSON.stringify(o.base).length <= 64 * 1024 ? { base: o.base } : {}),
    ...(o.device && typeof o.device.id === 'string' && typeof o.device.name === 'string'
      ? { device: { id: o.device.id, name: o.device.name.slice(0, 80) } }
      : {}),
  }));
}

/** Unlike an explicit edit, a reversal only applies where the value has not been touched since the copy made it: the
 * changes of a send's undo (by index) another copy wrote over since its revision, or all of them when the room's log
 * (since) no longer reaches back, are left out and their indexes put in skipped. now: the room's revision. */
export async function reversible(
  now: number,
  copy: string,
  m: Extract<ToRoom, { t: 'change' }>,
  skipped: number[],
  since: (rev: number) => Promise<Applied[] | null>,
) {
  if (!m.undo) return m.changes;
  const { rev, indexes } = m.undo;
  if (rev === now) return m.changes;
  const guarded = new Set(indexes);
  const log = now - rev > LOG ? null : await since(rev);
  const complete = log && log.length === now - rev && log.every((a, i) => a.rev === rev + i + 1);
  return m.changes.filter((c, i) => {
    if (!guarded.has(i) || (complete && !log.some((a) => a.by !== copy && a.changes.some((d) => undoConflict(c, d))))) return true;
    skipped.push(i);
    return false;
  });
}
