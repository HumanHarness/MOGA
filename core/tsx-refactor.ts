// An edit_tsx or move_element can relocate an element with a single operation. Other
// combinations of removal and creation are separate identities, even with identical contents.
import { BORN, same, valueAt, type Applied, type Change, type Files, type Origin, type ToRoom } from './sync-patch.ts';
import { isTree, isTsxPath } from './tsx-tree.ts';

type Write = Extract<ToRoom, { t: 'change' }>;
const elementPath = (p: string[]) => p.length >= 4 && p.length % 2 === 0 && p.every((s, i) => (i % 2 ? /^#.+/.test(s) : s === (i ? 'children' : 'root')));
const element = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { id?: unknown }).id === 'string';

function pair(changes: Change[], from: Origin | undefined) {
  const op = Array.isArray(from?.commits) && from.commits.length === 1 && from.commits[0]?.op;
  if (op !== 'edit_tsx' && op !== 'move_element') return;
  const items = changes.filter((c) => isTsxPath(c.file) && elementPath(c.path));
  if (items.length !== 2) return;
  const remove = items.find((c) => 'del' in c);
  const add = items.find((c) => 'value' in c && c.add);
  if (
    !remove ||
    !('del' in remove) ||
    !remove.born ||
    !Number.isSafeInteger(remove.born) ||
    remove.born < 1 ||
    'value' in remove ||
    !add ||
    !('value' in add) ||
    'del' in add ||
    !element(add.value) ||
    remove.file !== add.file ||
    add.path.at(-1) !== '#' + add.value.id
  )
    return;
  if (changes.some((c) => c.file === add.file && c !== remove && c !== add && !('order' in c) && c.path.at(-2) !== 'attrs')) return;
  const sameParent = same(remove.path.slice(0, -1), add.path.slice(0, -1));
  const sameId = remove.path.at(-1) === add.path.at(-1);
  if (sameParent === sameId) return; // A single operation changes either the parent or the id.
  return { remove, add };
}

// Only the writer knows whether the moved subtree is unchanged from its base.
export function tsxIntent(files: Files, rev: number, changes: Change[], from: Origin | undefined) {
  if (!changes.some((c) => isTsxPath(c.file))) return;
  const p = pair(changes, from);
  if (p) {
    const old = valueAt(files[p.remove.file], p.remove.path);
    const into = valueAt(files[p.add.file], p.add.path.slice(0, -2)) as Record<string, unknown> | undefined;
    const birth = into?.[BORN];
    if (typeof birth === 'number' && element(old) && element(p.add.value) && same({ ...old, id: p.add.value.id }, p.add.value)) return { rev, into: birth };
  }
  return { rev };
}

// Only edits to the relocated element's own attributes follow it. Its old path on its
// own is insufficient. Its birth stamp must also match every step of the chain.
export function followMove(changes: Change[], event: Applied, ordinary = changes) {
  if (!event.moved) return changes;
  const p = pair(event.changes, event.from);
  if (!p) return changes;
  const { remove, add } = p;
  return changes.map((c) => {
    if (
      c.file !== remove.file ||
      !('born' in c) ||
      c.born !== remove.born ||
      (ordinary !== changes && !ordinary.includes(c)) ||
      c.path.length !== remove.path.length + 2 ||
      c.path.at(-2) !== 'attrs' ||
      !same(c.path.slice(0, -2), remove.path)
    )
      return c;
    return { ...c, path: [...add.path, ...c.path.slice(-2)], born: event.rev };
  });
}

export type Refactor = { rev: number; into: number; from?: Origin };
export type Retry = { changes: Change[]; refactor?: Refactor };

// A fenced send is recomputed from disk after restart. Only reuse its intent if
// both endpoints still match and the disk still describes the same pure move.
export function retryMove(base: Files, changes: Change[], retry?: Retry) {
  const intent = retry?.refactor;
  if (!retry || !intent) return;
  const original = pair(retry.changes, intent.from);
  const now = pair(changes, intent.from);
  if (
    !original ||
    !now ||
    original.remove.file !== now.remove.file ||
    original.remove.born !== now.remove.born ||
    !same(original.remove.path, now.remove.path) ||
    !same(original.add.path, now.add.path)
  )
    return;
  if (tsxIntent(base, intent.rev, changes, intent.from)?.into === intent.into) return intent;
}

// The writer overlays an unacknowledged move using the same identity checks as
// the room. Only the room assigns the official birth at the destination.
export function projectMove(files: Files, changes: Change[], intent: Refactor, birth?: number): { changes: Change[]; moved?: true } {
  const { rev: at, into, from } = intent;
  const p = pair(changes, from);
  if (!p) return { changes };
  const { remove, add } = p;
  const tree = files[remove.file];
  const source = valueAt(tree, remove.path);
  const parent = add.path.slice(0, -1);
  const destination = valueAt(tree, parent.slice(0, -1));
  // Never remove an element if its destination disappeared, was taken or sits inside itself.
  if (
    !isTree(tree) ||
    !element(source) ||
    source[BORN] !== remove.born ||
    remove.born! > at ||
    !Number.isSafeInteger(into) ||
    into < 1 ||
    into > at ||
    !element(destination) ||
    destination[BORN] !== into ||
    !Array.isArray(valueAt(tree, parent)) ||
    valueAt(tree, add.path) !== undefined ||
    same(parent.slice(0, remove.path.length), remove.path) ||
    !element(add.value) ||
    source.tag !== add.value.tag
  )
    return { changes: changes.filter((c) => c.file !== remove.file) };
  const value: Record<string, unknown> = { ...source, id: add.value.id };
  if (birth !== undefined) value[BORN] = birth;
  else delete value[BORN];
  return { changes: changes.map((c) => (c === add ? { ...add, value } : c)), moved: true };
}

export async function relocate(
  files: Files,
  changes: Change[],
  m: Write,
  rev: number,
  limit: number,
  since: (base: number) => Promise<Applied[] | null>,
): Promise<{ changes: Change[]; moved?: true }> {
  const at = m.tsx?.rev;
  if (m.undo || m.seed || at === undefined || !Number.isSafeInteger(at) || at < 1 || at > rev) return { changes };
  const into = m.tsx?.into;
  if (into !== undefined) return projectMove(files, changes, { rev: at, into, from: m.from }, rev + 1);
  if (
    at === rev ||
    rev - at > limit ||
    !changes.some((c) => {
      if (!isTsxPath(c.file) || !('born' in c) || !c.born || c.path.at(-2) !== 'attrs') return false;
      const now = valueAt(files[c.file], c.path.slice(0, -2));
      return !element(now) || now[BORN] !== c.born;
    })
  )
    return { changes };
  const log = await since(at);
  if (log?.length === rev - at && log.every((e, i) => e.rev === at + i + 1)) {
    for (const event of log) changes = followMove(changes, event);
  }
  return { changes };
}
