// A tree read again keeps the parts that say the same as the tree held (#1834). A write changes one element, but the
// answer is parsed whole, so every element of it is a new object, and a panel with a row an element works every row out
// again. Taking the held object wherever the two are equal leaves only the elements that changed, and those above them,
// new. Trees are never changed in place, so a part can stand in two of them. A leaf of the tree (DP1).

/** `next`, with each part equal to the same part of `held` taken from `held`; `held` itself when all of it is. A list
 * of things with ids is matched by id, so an element added or moved leaves the others as they were. */
export function shareTree<T>(held: unknown, next: T): T {
  if (held === next || typeof next !== 'object' || next === null || typeof held !== 'object' || held === null) return next;
  if (Array.isArray(next)) return Array.isArray(held) ? (shareList(held, next) as T) : next;
  if (Array.isArray(held)) return next;
  const was = held as Record<string, unknown>;
  const now = next as Record<string, unknown>;
  const keys = Object.keys(now);
  const before = Object.keys(was);
  // The order of attributes is the file's own, so another order is another element.
  let same = keys.length === before.length;
  const out: Record<string, unknown> = {};
  keys.forEach((k, i) => {
    out[k] = Object.hasOwn(was, k) ? shareTree(was[k], now[k]) : now[k];
    if (before[i] !== k || out[k] !== was[k]) same = false;
  });
  return (same ? held : out) as T;
}

function shareList(held: unknown[], next: unknown[]): unknown[] {
  const id = (v: unknown) => (typeof v === 'object' && v !== null ? (v as { id?: unknown }).id : undefined);
  const byId = new Map(held.flatMap((v) => (typeof id(v) === 'string' ? [[id(v), v] as const] : [])));
  const out = next.map((v, i) => shareTree(typeof id(v) === 'string' ? byId.get(id(v)) : held[i], v));
  return out.length === held.length && out.every((v, i) => v === held[i]) ? held : out;
}
