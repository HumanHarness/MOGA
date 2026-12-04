// What an edit answers an outside agent: what changed, not the whole document again. The agent reads every answer
// again on each later request of its turn, so a patch that answered with the composition (code layers' pages
// included) cost it some 30K tokens on every request after it. The Studio and the command line keep the full answer.
import type { Doc } from '../core/types.ts';

/** A string longer than this in an edit's answer is the agent's own page, script or source: not repeated. */
const LONG = 1500;

type El = Record<string, unknown> & { id?: string; elements?: El[] };

/** Every element of a document by id, each without the elements nested in it (they are entries of their own). */
function byId(els: El[] | undefined, out = new Map<string, string>()): Map<string, string> {
  for (const e of els ?? []) {
    const { elements, ...own } = e;
    if (typeof e.id === 'string') out.set(e.id, JSON.stringify(own));
    byId(elements, out);
  }
  return out;
}

/** Long strings replaced by their length and where to read them. */
export function trimLong(v: unknown, where: string): unknown {
  if (typeof v === 'string') return v.length > LONG ? `[${v.length} characters, not repeated: ${where}]` : v;
  if (Array.isArray(v)) return v.map((x) => trimLong(x, where));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trimLong(x, where)]));
  return v;
}

const isDoc = (r: unknown): r is Doc & Record<string, unknown> =>
  !!r && typeof r === 'object' && Array.isArray((r as Doc).elements) && 'version' in r && 'meta' in r;

/** An edit's answer for an agent: a whole document becomes the elements added, changed and removed (and the meta
 * when it changed) against `before`, next to whatever else it said (lint); long strings anywhere are left out. */
export function compactEdit(result: unknown, composition: string | undefined, before: Doc | undefined): unknown {
  const where = composition ? `get_composition { name: "${composition}", element } reads it` : 'read_item reads it';
  if (!isDoc(result) || !before) return trimLong(result, where);
  const { version: _v, meta, elements, ...rest } = result;
  const was = byId(before.elements as El[]),
    now = byId(elements as El[]);
  const added: unknown[] = [],
    changed: unknown[] = [];
  for (const [id, json] of now) {
    if (!was.has(id)) added.push(JSON.parse(json));
    else if (was.get(id) !== json) changed.push(JSON.parse(json));
  }
  const removed = [...was.keys()].filter((id) => !now.has(id));
  const metaChanged = JSON.stringify(meta) !== JSON.stringify(before.meta);
  return trimLong(
    {
      composition,
      ...(metaChanged ? { meta } : {}),
      ...(added.length ? { added } : {}),
      ...(changed.length ? { changed } : {}),
      ...(removed.length ? { removed } : {}),
      ...(!metaChanged && !added.length && !changed.length && !removed.length ? { unchanged: true } : {}),
      ...rest,
    },
    where,
  );
}
