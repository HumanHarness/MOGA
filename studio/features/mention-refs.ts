// What a reply points at, read from the mentions it writes: the agent cites what it changed or means in the form the
// person's own @-mentions reach it (<mention kind="commit" id="…"/>, agent/ref-material.ts CITING), and the Studio shows each as
// a chip that opens it (reply-mentions.tsx). Kept apart from the drawing so the tests read it in Node.

import type { ComparisonSource } from '../../core/history.ts';

export type Mention =
  /** One version of the history, or a run of them (first..last), looked at before and after. */
  | { kind: 'commit'; first: string; last: string }
  | { kind: 'composition'; id: string }
  | { kind: 'element'; composition: string; id: string }
  | { kind: 'asset'; id: string }
  | { kind: 'media'; id: string }
  | { kind: 'reference'; id: string }
  | { kind: 'chat'; id: string };

/** A version as the history lists it: what a change is compared against. */
export type Version = { id: string; parent: string | null };

/** A mention's attributes as Markdown hands them over: what it points at, or null for one the Studio cannot open. */
export function mentionOf(a: Record<string, string> | undefined): Mention | null {
  const kind = a?.kind?.trim();
  const id = a?.id?.trim() ?? '';
  if (!kind || !id) return null;
  if (kind === 'commit') {
    const [first, last] = id.split('..').map((x) => x.trim());
    return first ? { kind, first, last: last || first } : null;
  }
  // an element is a layer in the person's own mentions (api.ts Ref), its composition beside it or before a slash
  if (kind === 'element' || kind === 'layer') {
    const composition = a?.composition?.trim() || (id.includes('/') ? id.slice(0, id.indexOf('/')) : '');
    const own = id.includes('/') && !a?.composition ? id.slice(id.indexOf('/') + 1) : id;
    return composition && own ? { kind: 'element', composition, id: own } : null;
  }
  if (kind === 'composition' || kind === 'asset' || kind === 'media' || kind === 'reference' || kind === 'chat') return { kind, id };
  return null;
}

// A branch head can be the base commit itself. Keep that citation, and all ranges, in the history.
export function branchCitation(id: string, comparisons: readonly { compare: ComparisonSource[] }[], versions: readonly Version[]): boolean {
  return comparisons.some((c) => c.compare.some((s) => s.branch && s.version === id)) && !versions.some((v) => v.id === id);
}

/** The change a commit mention shows: from the version before its first to its last (versions newest first), or null
 * when the history does not hold them (yet, or any more), or the first has nothing before it. */
export function changeOf(m: Extract<Mention, { kind: 'commit' }>, versions: readonly Version[]): { from: string; to: string } | null {
  const first = versions.find((v) => v.id === m.first);
  const last = versions.find((v) => v.id === m.last);
  if (!first?.parent || !last) return null;
  // a run named the wrong way round is the same run
  const [a, b] = versions.indexOf(first) < versions.indexOf(last) ? [last, first] : [first, last];
  return a.parent ? { from: a.parent, to: b.id } : null;
}
