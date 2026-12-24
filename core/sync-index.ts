// A project's index files (docs/decisions/sync.md#index-files): lists of names and maps of entries that every device
// adds to, so two devices adding at once each keep theirs. Said per property they already do, but not when the file (or
// a map in it) is new on both, nor in a list of names, which is one value: the later copy's then replaced the other's,
// and a file brought in lost its id or a folder its place in the library. A change to one of these says what it was made
// on (`onto`): a list, so that only the names added and removed since are, or null, nothing there, so that a map is
// added to one another copy made meanwhile. A room from before ignores it and applies the whole value, as it did.

/** What a list or map was where the change was made: its names, or null when it was not there. */
export type Onto = string[] | null;
/** A change as this module reads one (core/sync-patch.ts Change): it sets or removes the value at a path, or orders it. */
type Patch = { file: string; path: string[]; onto?: Onto } & ({ value: unknown } | { del: true } | { order: string[] });

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isNames = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Each file's lists of names and maps of entries, by path; `*` is any key. */
const INDEX: Record<string, { lists: string[]; maps: string[] }> = {
  'library/media.json': { lists: [], maps: [''] },
  'library/composition-note-addresses.json': { lists: [], maps: [''] },
  'descriptions.json': { lists: [], maps: [''] },
  'library/folders.json': { lists: ['folders', 'tags/*'], maps: ['', 'items', 'tags'] },
  'moga.json': { lists: ['references'], maps: ['packages', 'bundles'] },
};
const at = (places: string[] | undefined, path: string[]) =>
  !!places?.some((p) => {
    const segs = p ? p.split('/') : [];
    return segs.length === path.length && segs.every((s, i) => s === '*' || s === path[i]);
  });

/** The change from a to b in an index file's list, or making one of its maps; undefined when it is neither. */
export function onto(file: string, path: string[], a: unknown, b: unknown) {
  const index = INDEX[file];
  if (!index) return;
  if (at(index.lists, path) && (a === undefined || isNames(a)) && (b === undefined || isNames(b))) {
    const was = a?.slice() ?? null;
    return b === undefined ? { file, path, del: true as const, onto: was } : { file, path, value: b.slice(), onto: was };
  }
  if (at(index.maps, path) && a === undefined && isMap(b)) return { file, path, value: structuredClone(b), onto: null };
}

/** A map with another's entries put in it: its own maps and lists merged, any other entry the one added. */
function merged(file: string, path: string[], current: unknown, value: unknown): unknown {
  const index = INDEX[file];
  if (at(index?.lists, path) && isNames(current) && isNames(value)) return [...new Set([...current, ...value])];
  if (!at(index?.maps, path) || !isMap(current) || !isMap(value)) return value;
  return { ...current, ...Object.fromEntries(Object.entries(value).map(([k, v]) => [k, merged(file, [...path, k], current[k], v)])) };
}

/** The change as it applies to what is there now, as every copy is told it. One whose hint is not its place's
 * is taken as it is, without it. */
export function resolveOnto<C extends Patch>(there: unknown, c: C): C {
  const was = c.onto;
  const change = { ...c };
  delete change.onto;
  // a list another copy took the last name out of is not there: none of the writer's old names comes back
  const current = there === undefined && was ? [] : there;
  if ('order' in change) return change;
  const { file, path } = change;
  if (at(INDEX[file]?.lists, path) && (was === null || isNames(was)) && isNames(current)) {
    const after = 'value' in change ? change.value : [];
    if (!isNames(after)) return change;
    const gone = new Set((was ?? []).filter((x) => !after.includes(x)));
    const added = after.filter((x) => !was?.includes(x));
    const value = [...new Set([...current.filter((x) => !gone.has(x)), ...added])];
    if ('del' in change && !value.length) return change;
    // what the writer had, no other copy having changed it: exactly what it wrote, its order too
    const alone = 'value' in change && current.length === (was?.length ?? 0) && current.every((x, i) => x === was?.[i]);
    return { file, path, value: alone ? after : value } as Patch as C;
  }
  if (was === null && 'value' in change && current !== undefined) return { ...change, value: merged(file, path, current, change.value) };
  return change;
}
