// Elements added on several copies at once under one id (docs/decisions/tsx-format.md#recommend): the room keeps the first
// where it is and puts the next in beside it under a free id. The copy that added that one gives it the new id in what
// it measures its own changes between, here, so what it went on to change goes to its own element.
import { same, valueAt, type Change, type Files, type Seg } from './sync-patch.ts';
import { freeId } from './tsx-tree.ts';

/** An item this copy added that is under another id now than where it was: in the files this copy measures its own
 * changes from and in those with the room's changes (core/sync-patch.ts `add` put it beside another, or no longer
 * needs to). value: the item as added, by which it is known (its id aside). */
export type Moved = { file: string; path: Seg[]; from: string; to: string; value: Record<string, unknown> };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idsOf = (items: unknown[]) => new Set(items.map((x) => (isObj(x) && typeof x.id === 'string' ? x.id : '')));

/** The id the item an add put in has in these files, known by its content (its own id first); undefined if not there. */
function addedAt(files: Files, c: Change): string | undefined {
  if (!('value' in c) || !c.add || !isObj(c.value)) return undefined;
  const holder = valueAt(files[c.file], c.path.slice(0, -1));
  if (!Array.isArray(holder)) return undefined;
  const value = c.value;
  if (holder.some((x) => same(x, value))) return String(value.id);
  const x = holder.find((y) => isObj(y) && same({ ...y, id: value.id }, value)) as Record<string, unknown> | undefined;
  return typeof x?.id === 'string' ? x.id : undefined;
}

/** The items these added (sent) that are under one id in `from` and another in `to` (formal/tsx/Tsx.tla, Hear). went:
 * the same changes as they are in `to`, where a file they name is under another name (core/sync-names.ts). */
export function movedAdds(from: Files, to: Files, sent: Change[], went: Change[] = sent): Moved[] {
  const out: Moved[] = [];
  for (const c of sent) {
    if (!('value' in c) || !c.add || !isObj(c.value)) continue;
    const a = addedAt(from, c);
    const b = addedAt(to, went.find((w) => w.file === c.file && 'add' in w && same(w.path, c.path)) ?? c);
    if (a && b && a !== b) out.push({ file: c.file, path: c.path.slice(0, -1), from: a, to: b, value: c.value });
  }
  return out;
}

/** Gives each moved item its new id, all at once, where `ref` (these files, unless given) still has it under the old
 * one. An item `ref` has under an id one moves to goes (the room removed it, or it is another of these); one `ref` does
 * not have there was added here since and no one else knows it yet, so it stays, under a free id. Done alike to the
 * trees this copy measures its own changes between, so a change it made to an item after adding it goes to that item,
 * not to the other (formal/tsx/Tsx.tla, RelabelBy). */
export function relabel(files: Files, moves: Moved[], ref: Files = files): void {
  const byHolder = new Map<unknown[], { from: Set<string>; to: Set<string>; known: Set<string>; pairs: [Record<string, unknown>, string][] }>();
  for (const m of moves) {
    const r = valueAt(ref[m.file], m.path);
    if (!Array.isArray(r)) continue;
    const was = r.find((y) => isObj(y) && y.id === m.from);
    if (!isObj(was) || !same({ ...was, id: m.value.id }, m.value)) continue;
    const holder = valueAt(files[m.file], m.path);
    if (!Array.isArray(holder)) continue;
    const x = holder.find((y) => isObj(y) && y.id === m.from) as Record<string, unknown> | undefined;
    const h = byHolder.get(holder) ?? { from: new Set(), to: new Set(), known: idsOf(r), pairs: [] };
    byHolder.set(holder, h);
    h.from.add(m.from);
    h.to.add(m.to);
    if (x) h.pairs.push([x, m.to]);
  }
  for (const [holder, h] of byHolder) {
    for (let i = holder.length - 1; i >= 0; i--) {
      const y = holder[i];
      if (isObj(y) && h.to.has(String(y.id)) && !h.from.has(String(y.id)) && h.known.has(String(y.id))) holder.splice(i, 1);
    }
    const taken = new Set([...idsOf(holder), ...h.known, ...h.to]);
    for (const y of holder) {
      if (!isObj(y) || !h.to.has(String(y.id)) || h.known.has(String(y.id))) continue;
      y.id = freeId(String(y.id), taken);
      taken.add(String(y.id));
    }
    for (const [x, t] of h.pairs) x.id = t;
  }
}
