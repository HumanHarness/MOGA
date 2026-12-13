// Group layers of a layer composition (docs/decisions/timeline.md#group-layer): timeline rows that hold adjacent layers
// so they are dragged together and folded away. The composition lists them (Doc.layer_groups) and each member names
// its own (Layer.layer_group); they draw nothing. `I9`: the members of a group are adjacent in element order.
import type { Doc, GroupLayer, Layer } from './types.ts';

/** Each group's members, in element order (the first drawn first, the last on top). */
export function membersOf(d: Doc): Map<string, Layer[]> {
  const out = new Map<string, Layer[]>((d.layer_groups ?? []).map((g) => [g.id, []]));
  for (const el of d.elements ?? []) if (el.layer_group !== undefined) out.get(el.layer_group)?.push(el);
  return out;
}

/** Where `I9` fails: the first group whose members are not side by side in element order, or null. */
export function scattered(d: Doc): string | null {
  const list = d.elements ?? [];
  for (const [id, ms] of membersOf(d)) {
    if (ms.length < 2) continue;
    const at = ms.map((m) => list.indexOf(m));
    if (at.at(-1)! - at[0]! !== ms.length - 1) return id;
  }
  return null;
}

/** Keeps the document's group layers whole after any edit: a member naming no group leaves it, a track composition and
 * a group with no members keep none, and a member set apart from the rest of its group (a copy pasted elsewhere, a
 * layer moved away) leaves it, the longest run of members staying in it. */
export function tidyGroups(d: Doc): void {
  const list = d.elements ?? [];
  const known = new Set(d.timeline === 'tracks' ? [] : (d.layer_groups ?? []).map((g) => g.id));
  for (const el of list) if (el.layer_group !== undefined && !known.has(el.layer_group)) delete el.layer_group;
  for (const [, ms] of membersOf(d)) {
    if (ms.length < 2) continue;
    // the runs of members side by side; all but the longest (the first of equals) leave
    const runs: Layer[][] = [];
    let last = -2;
    for (const m of ms) {
      const at = list.indexOf(m);
      if (at === last + 1) runs.at(-1)!.push(m);
      else runs.push([m]);
      last = at;
    }
    const keep = runs.reduce((a, b) => (b.length > a.length ? b : a));
    for (const r of runs) if (r !== keep) for (const m of r) delete m.layer_group;
  }
  const used = new Set(list.map((el) => el.layer_group).filter((g) => g !== undefined));
  const left = (d.layer_groups ?? []).filter((g) => used.has(g.id));
  if (left.length) d.layer_groups = left;
  else delete d.layer_groups;
}

/** A new group's id: g1, g2…, the first not taken by a group or an element. */
export function newGroupId(d: Doc, taken: Iterable<string>): string {
  const have = new Set([...(d.layer_groups ?? []).map((g) => g.id), ...taken]);
  let k = 1;
  while (have.has(`g${k}`)) k++;
  return `g${k}`;
}

export type { GroupLayer };
