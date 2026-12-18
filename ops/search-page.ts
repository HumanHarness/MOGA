// Keep the response valid at the model boundary. Page complete hits, never a serialized prefix.
import { MAX_RESULT } from '../agent/results.ts';

type Hit = Record<string, unknown>;

function summary(row: Hit): Hit {
  if (row.kind === 'preset' && row.family === 'motion') {
    const { name, role, ref, description } = row;
    return { name, role, ref, description };
  }
  if (row.kind === 'skill' && !row.ref) return { ...row, ref: 'skill:' + row.name };
  if (row.kind === 'token') {
    const { ref, type, value, dark } = row;
    return { ref, type, value, ...(dark !== value ? { dark } : {}) };
  }
  return row;
}

export function searchPage(rows: Hit[], cursor = 0, limit = 20) {
  if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > rows.length) throw new Error('Invalid cursor. Repeat the search without cursor.');
  const items: Hit[] = [];
  let left = MAX_RESULT - 100;
  for (const row of rows.slice(cursor, cursor + limit)) {
    let item = summary(row);
    if (JSON.stringify(item).length > MAX_RESULT - 101) {
      const { kind, ref, id, name, title, path } = item;
      item = { kind, ref, id, name, title, path, truncated: true };
      if (JSON.stringify(item).length > MAX_RESULT - 101) throw new Error('Search hit too large. Narrow q or filter.');
    }
    const size = JSON.stringify(item).length + 1;
    if (size > left) break;
    items.push(item);
    left -= size;
  }
  const next = cursor + items.length;
  return { items, total: rows.length, ...(next < rows.length ? { nextCursor: next } : {}) };
}

/** Detail may include a whole guide. Return lossless pages of its JSON text only when it won't fit. */
export function searchDetail(value: unknown, cursor = 0) {
  const source = JSON.stringify(value);
  if (!source) throw new Error('Reference is unavailable');
  if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > source.length) throw new Error('Invalid detail cursor');
  if (!cursor && source.length <= MAX_RESULT) return value;
  let end = Math.min(source.length, cursor + MAX_RESULT - 120);
  while (JSON.stringify(source.slice(cursor, end)).length > MAX_RESULT - 120) end = cursor + Math.ceil((end - cursor) / 2);
  if (end < source.length && /[\uD800-\uDBFF]/.test(source[end - 1]!)) end--;
  return { jsonPart: source.slice(cursor, end), ...(end < source.length ? { nextCursor: end } : {}) };
}
