// A file moved while another copy names it (docs/decisions/sync.md#moved-files, #2680). TSX names files by path, and a
// path may be another file's, or nobody's, by the time a change lands. So a change that names a file says which one
// (`names`: the path as it writes it, the file's id), read from the media table its copy had when it made it, and the
// name goes in as the path that file has then. What the project says already is about the files as the project has them:
// where a change moves one, the room says first where its name goes everywhere (`movedNames`), then applies the change.
// No copy writes anything of its own for either, so nobody's value or step is said to be written over. Checked in
// formal/media-ids/Names.tla and test/media-follow-sync.test.ts.
import { leftPlaces, namesIn, renameInValue, renameMedia, wasAt, type Placed } from './media-names.ts';
import { applyAll, diff, type Change, type DiffOptions, type Files } from './sync-patch.ts';
import { isTree, isTsxPath } from './tsx-tree.ts';

const TABLE = 'library/media.json';
const MEDIA = 'media/';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const places = (v: unknown): string[] => (Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : []);
/** The entries of files in media/, by id: a linked video's path is its device's own. */
const entries = (table: unknown): Map<string, Placed> =>
  new Map(
    Object.entries(isObj(table) ? table : {}).flatMap(([id, e]) =>
      isObj(e) && typeof e.path === 'string' && e.path.startsWith(MEDIA) ? [[id, { ...e, was: places(e.was) } as Placed] as const] : [],
    ),
  );
/** Where the changes put the file of each id they put somewhere. */
function putAt(changes: Change[]): Map<string, string> {
  const out = new Map<string, string>();
  const put = (id: string, path: unknown) => typeof path === 'string' && path.startsWith(MEDIA) && out.set(id, path);
  for (const c of changes) {
    if (c.file !== TABLE || !('value' in c)) continue;
    const [id, key] = c.path;
    if (id === undefined) for (const [k, e] of Object.entries(isObj(c.value) ? c.value : {})) put(k, isObj(e) && e.path);
    else if (key === undefined) put(id, isObj(c.value) && c.value.path);
    else if (key === 'path') put(id, c.value);
  }
  return out;
}
/** A path as TSX writes it, without the slash it may start with. */
const bare = (name: string) => name.replace(/^\/(?=media\/)/, '');
type Naming = Change & { value: unknown };
const isNaming = (c: Change): c is Naming => 'value' in c && isTsxPath(c.file);

/** The changes, each that names files saying which: by the table they were made on (table), with what they change in it. */
export function markNames<C extends Change>(changes: C[], table: unknown): C[] {
  const named = new Map<Change, string[]>();
  for (const c of changes) {
    const names = isNaming(c)
      ? namesIn(c.path, c.value)
          .map(bare)
          .filter((n) => n.startsWith(MEDIA))
      : [];
    if (names.length) named.set(c, names);
  }
  if (!named.size) return changes;
  const now: Files = { [TABLE]: structuredClone(isObj(table) ? table : {}) };
  applyAll(now, structuredClone(changes.filter((c) => c.file === TABLE)));
  const all = entries(now[TABLE]);
  const ids = new Map([...all].map(([id, e]) => [e.path, id]));
  // a name still of an old place (text that did not parse until now) means the file that was there
  const left = leftPlaces(all.values(), () => false);
  return changes.map((c) => {
    const names = [...new Set(named.get(c))].sort().flatMap((n) => {
      const id = ids.get(n) ?? ids.get(left.get(n) ?? '');
      return id === undefined ? [] : [[n, id] as const];
    });
    return names.length ? { ...c, names: Object.fromEntries(names) } : c;
  });
}

/** The changes as they go into these files: each name as the path its file has with them in, and a file moved by two
 * copies keeping every place it was at. The marks stay, for the next time the change goes onto other files. */
export function nameNow<C extends Change>(files: Files, changes: C[]): C[] {
  const naming = changes.some((c) => 'names' in c);
  const moving = changes.some((c) => c.file === TABLE && c.path[1] === 'was');
  if (!naming && !moving) return changes;
  const put = putAt(changes);
  const all = entries(files[TABLE]);
  return changes.map((c): C => {
    const [id, key] = c.path;
    if (c.file === TABLE && key === 'was' && 'value' in c && put.has(id!) && all.has(id!)) {
      const e = all.get(id!)!;
      return { ...c, value: wasAt(put.get(id!)!, e.was ?? [], places(c.value), [e.path]) };
    }
    const names: unknown = 'names' in c ? c.names : undefined; // from another device
    if (!isNaming(c) || !isObj(names)) return c;
    const now = new Map(
      Object.entries(names).flatMap(([n, of]) => {
        const at = typeof of === 'string' ? (put.get(of) ?? all.get(of)?.path) : undefined;
        return at === undefined || at === n ? [] : [[n, at] as const];
      }),
    );
    if (!now.size) return c;
    const value = renameInValue(c.path, c.value, (name) => now.get(bare(name)));
    return { ...c, value, names: Object.fromEntries(Object.entries(names).map(([n, of]) => [now.get(n) ?? n, of])) };
  });
}

/** What goes before the changes: the names the project's TSX files have of the files they move, where those go. */
export function movedNames(files: Files, changes: Change[]): Change[] {
  const put = putAt(changes);
  if (!put.size) return [];
  const all = entries(files[TABLE]);
  const to = new Map([...all].flatMap(([id, e]) => (put.has(id) && put.get(id) !== e.path ? [[e.path, put.get(id)!] as const] : [])));
  for (const [id, e] of all) if (!put.has(id)) to.delete(e.path); // another id's file is there still, with the same bytes
  if (!to.size) return [];
  return Object.keys(files).flatMap((file) => {
    const tree = files[file];
    return isTsxPath(file) && isTree(tree)
      ? diff(
          file,
          tree,
          renameMedia(tree, (name) => to.get(bare(name))),
        )
      : [];
  });
}

/** The changes after the names they move (`movedNames`), as they go on top of a project. */
export const withMoved = (files: Files, changes: Change[]): Change[] => [...movedNames(files, changes), ...changes];

/** What changed here (changes: from `base` to `local`), a file's name taken for the file it means: an element that
 * follows a file moved here says nothing, and one given another file, brought in where that one was, is a change though
 * its text is the same. */
export function byMeaning(base: Files, local: Files, changes: Change[], o: DiffOptions = {}): Change[] {
  const moved = movedNames(base, changes).filter((c) => c.file in local);
  if (!moved.length) return changes;
  const files = new Set(moved.map((c) => c.file));
  const now: Files = Object.fromEntries([...files].map((f) => [f, structuredClone(base[f])]));
  applyAll(now, moved);
  return [...changes.filter((c) => !files.has(c.file)), ...[...files].flatMap((f) => diff(f, now[f], local[f], [], o))];
}
