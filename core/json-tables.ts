// Id-keyed tables in a project's JSON documents, written in one key order (docs/decisions/sync.md#key-order): a map
// whose keys are ids, names or source strings, where nothing reads meaning into the order. Live sync merges them per
// key, and the room appends a key it has not had at the end (core/sync-patch.ts applyOne), while a copy that adds the
// same key in its own writer puts it elsewhere; receiving then sees the same value and writes nothing, so the two copies
// would hold equal values in different bytes for good. Every writer of these documents, and formatFile for what the
// room sends, writes them through `jsonText`, so a document's bytes depend only on its value.
//
// The order is code-unit order (`<`), the same on every machine; localeCompare depends on the machine's locale and
// ICU version. A key that reads as an array index (`"12"`) is still listed first by JSON.stringify whatever order it
// was put in, which is the same on every copy too.

/** Each document with tables in it, and where they are in it: [] the document itself, a `*` segment every key there. */
const TABLES: { file: RegExp; at: string[][] }[] = [
  // media by id (ops/media-ids.ts)
  { file: /^library\/media\.json$/, at: [[]] },
  // translations by source string (ops/project.ts putMessages)
  { file: /^locales\/[^/]+\.json$/, at: [[]] },
  // what each reader has read, by reader, then by note id (ops/inbox.ts markRead)
  { file: /^library\/reads\.json$/, at: [[], ['*']] },
  // where a note's layer moved, by note id (ops/separate-compositions.ts)
  { file: /^library\/composition-note-addresses\.json$/, at: [[]] },
  // what an item is, by ref (ops/descriptions.ts)
  { file: /^descriptions\.json$/, at: [[]] },
  // where each item is filed and its tags, by "<kind>:<name>" (ops/organize.ts); `folders` is an array, left alone
  { file: /^library\/folders\.json$/, at: [['items'], ['tags']] },
  // the packages and bundles a project took in, by tag or name, and a bundle's items by "<kind>:<name>"
  // (ops/packages.ts, source-packages.ts, bundles.ts); the rest of moga.json keeps its order
  { file: /^moga\.json$/, at: [['packages'], ['bundles'], ['bundles', '*', 'items']] },
];

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A map's entries in code-unit order of their keys. */
export function sortedKeys<T>(m: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function sortAt(v: unknown, at: string[]): unknown {
  if (!isMap(v)) return v;
  if (!at.length) return sortedKeys(v);
  const [head, ...rest] = at;
  if (head === '*') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sortAt(x, rest)]));
  return head in v ? { ...v, [head]: sortAt(v[head], rest) } : v;
}

/** A document's value with its tables (if `file`, relative to the project with `/`, has any) in key order; anything
 * else as it was. Never changes `v`. */
export function inKeyOrder(file: string, v: unknown): unknown {
  const t = TABLES.find((x) => x.file.test(file));
  return t ? t.at.reduce(sortAt, v) : v;
}

/** The bytes MOGA writes for a JSON document: two-space JSON with a newline, its tables in key order. */
export function jsonText(file: string, v: unknown, replacer?: (key: string, value: unknown) => unknown): string {
  return JSON.stringify(inKeyOrder(file, v), replacer, 2) + '\n';
}
