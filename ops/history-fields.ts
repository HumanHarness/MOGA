// What changed inside one file between two versions of it, field by field, for the history (ops/history.ts diff).
import { migrate } from '../core/migrate.ts';
import type { Change } from '../core/history.ts';
import { parseFile } from '../core/sync-patch.ts';
import { isTree, isTsxPath } from '../core/tsx-tree.ts';

/** A file's JSON as it is read today: a composition written before version 2 (scenes) as elements and compositions. */
export const current = (file: string, v: unknown): unknown => (/^compositions\/.+\.json$/.test(file) && v && typeof v === 'object' ? migrate(v) : v);

export type FieldChange = { path: string; before?: unknown; after?: unknown };
/** What changed inside a JSON document, field by field (arrays of items with ids are matched by id). */
export function fieldDiff(a: unknown, b: unknown, at = ''): FieldChange[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
  const byId = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every((y) => obj(y) && typeof y.id === 'string');
  if (byId(a) && byId(b)) {
    const ids = [...new Set([...a.map((x) => x.id), ...b.map((x) => x.id)])];
    return ids.flatMap((id) =>
      fieldDiff(
        a.find((x) => x.id === id),
        b.find((x) => x.id === id),
        `${at}/${id}`,
      ),
    );
  }
  if (obj(a) && obj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => fieldDiff(a[k], b[k], `${at}/${k}`));
  return [{ path: at || '/', ...(a === undefined ? {} : { before: a }), ...(b === undefined ? {} : { after: b }) }];
}

/** What a change did inside its file. A TSX composition that parses on both sides changes element by element (children by
 * id, attributes by name); a version that does not parse is compared as its text. text: a version's, by its hash. */
export function fieldsOf(c: Change, text: (hash: string, file: string) => string): FieldChange[] {
  const f = c.path;
  const json = f.endsWith('.json');
  if (!json && !isTsxPath(f)) return [];
  const read = (h?: string | null) => (h ? (json ? current(f, parseFile(f, text(h, f))) : parseFile(f, text(h, f))) : undefined);
  const [x, y] = [read(c.before), read(c.after)];
  return json || ((x === undefined || isTree(x)) && (y === undefined || isTree(y))) ? fieldDiff(x, y) : [];
}
