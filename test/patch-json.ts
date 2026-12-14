// A composition in JSON changed by a JSON Patch (RFC 6902: add, replace, remove, test) and written back whole with
// put_composition: how a test sets up or changes one, now that no operation takes a patch. In a list, a step may name an
// item by its id instead of its index (/elements/team/elements/card1/props/x), and an element's id alone finds it at any
// depth (/elements/card1/props/x).

export type PatchOp = { op: 'add' | 'replace' | 'remove' | 'test'; path: string; value?: unknown };
const idOf = (v: unknown) => (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : undefined);
/** A path step in a list: its index, or the index of the item with that id; -1 when there is none. */
function step(list: unknown[], k: string): number {
  if (/^\d+$/.test(k)) return Number(k);
  return list.findIndex((v) => idOf(v) === k);
}
/** The list of elements, at any depth below this one, that holds the element with that id (ids are unique in a
 * composition, so /elements/headline/props/y finds headline inside the composition nested around it). */
function holding(list: unknown[], id: string): unknown[] | undefined {
  for (const v of list) {
    const inner = v && typeof v === 'object' ? (v as { elements?: unknown }).elements : undefined;
    if (!Array.isArray(inner)) continue;
    if (inner.some((x) => idOf(x) === id)) return inner;
    const deeper = holding(inner, id);
    if (deeper) return deeper;
  }
  return undefined;
}
/** Why a step of a patch path is not there, with what is. */
function missing(path: string, at: string[], k: string, parent: unknown): Error {
  const where = '/' + at.join('/');
  const there = Array.isArray(parent) ? parent.map((v, n) => idOf(v) ?? String(n)) : parent && typeof parent === 'object' ? Object.keys(parent) : [];
  return new Error(
    `patch path ${path} does not exist: nothing at "${k}" under ${where === '/' ? 'the top' : where}${there.length ? ` (there: ${there.slice(0, 30).join(', ')}${there.length > 30 ? ', …' : ''})` : ''}`,
  );
}
export function applyPatch<T>(doc: T, ops: PatchOp[]): T {
  const out = structuredClone(doc);
  for (const op of ops) {
    const keys = op.path
      .split('/')
      .slice(1)
      .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = keys.pop() ?? '';
    // JSON documents are untyped trees here; the result is validated by compiling it
    let parent: any = out;
    const at: string[] = [];
    for (const k of keys) {
      // an element named by id where it is nested deeper than the path says
      if (Array.isArray(parent) && at.at(-1) === 'elements' && step(parent, k) < 0 && !/^\d+$/.test(k)) parent = holding(parent, k) ?? parent;
      const key = Array.isArray(parent) ? step(parent, k) : k;
      if (parent?.[key] === undefined) throw missing(op.path, at, k, parent);
      parent = parent[key];
      at.push(k);
    }
    if (Array.isArray(parent) && at.at(-1) === 'elements' && last !== '-' && !/^\d+$/.test(last) && step(parent, last) < 0)
      parent = holding(parent, last) ?? parent;
    const idx: any = Array.isArray(parent) ? (last === '-' ? parent.length : step(parent, last)) : last;
    if (Array.isArray(parent) && idx < 0) throw missing(op.path, at, last, parent);
    if (op.op === 'add') {
      if (Array.isArray(parent)) parent.splice(idx, 0, op.value);
      else parent[idx] = op.value;
    } else if (op.op === 'replace') {
      if (!(idx in parent)) {
        const e = missing(op.path, at, last, parent);
        // RFC 6902: replace needs the key to be there; a new one is set with add
        throw Array.isArray(parent)
          ? e
          : new Error(`${e.message}; "replace" needs a value already there; "add" sets one (e.g. a prop the layer takes from its asset), or use set_props`);
      }
      parent[idx] = op.value;
    } else if (op.op === 'remove') {
      if (Array.isArray(parent)) parent.splice(idx, 1);
      else delete parent[idx];
    } else if (op.op === 'test') {
      if (JSON.stringify(parent[idx]) !== JSON.stringify(op.value)) throw new Error(`patch test failed at ${op.path}`);
    } else throw new Error(`unsupported patch op ${op.op}`);
  }
  return out;
}

type Run = (op: string, input: any, ...rest: any[]) => Promise<any>;
/** Composition `name` read with get_composition, patched, and written back with put_composition (its message kept). */
export async function patchJson(run: Run, i: { name: string; patch: unknown[]; message?: string }, ...rest: any[]): Promise<any> {
  const doc = await run('get_composition', { name: i.name }, ...rest);
  const composition = applyPatch(doc, i.patch as PatchOp[]);
  return run('put_composition', { name: i.name, composition, ...(i.message ? { message: i.message } : {}) }, ...rest);
}
