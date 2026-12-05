// An item's tags as everyone sees them (DP1): the ones put on it (organize.ts keeps them beside where it is filed)
// and the ones its description gives (descriptions.ts), one list, each written as tags.ts writes a tag. What the
// library shows on a row, what search finds it by, and what a package it goes into carries, with its description.
import { describedRef, descriptionOf, readDescriptions, writeDescription, type Description } from './descriptions.ts';
import type { Described } from './package-format.ts';
import { keyOf, tagged, type Item } from './organize.ts';
import type { Project } from './project.ts';
import { normaliseTags } from './tags.ts';

/** The ref an item's description is kept under (descriptions.ts), for the kinds that have one. */
export function describedAs(p: Project, i: { kind: string; name: string }): string | undefined {
  if (i.kind === 'composition' || i.kind === 'asset' || i.kind === 'component') return `${i.kind}:${i.name}`;
  if (i.kind !== 'media' && i.kind !== 'reference') return undefined;
  try {
    return describedRef(`media:${i.name}`, p.dir).ref;
  } catch {
    return undefined;
  }
}

/** Reads the project's tags once and answers each item's. */
export function tagReader(p: Project): (i: { kind: string; name: string }) => string[] {
  const own = tagged(p);
  let said: Record<string, Description> | undefined;
  return (i) => {
    const d = describedAs(p, i);
    said ??= d ? readDescriptions(p) : undefined;
    // a video is listed as a reference but filed as media by a bundle: its tags may be kept under either
    const alias = i.kind === 'reference' ? (own[`media:${i.name}`] ?? []) : [];
    return normaliseTags([...(own[keyOf(i as Item)] ?? []), ...alias, ...((d && said?.[d]?.tags) ?? [])], Infinity);
  };
}

/** What an item shows as a package carries it (its description's text and spans), when it has one that still
 * describes it as it is now. */
export function describedOf(p: Project, i: { kind: string; name: string }): Described | undefined {
  const ref = describedAs(p, i);
  const d = ref ? descriptionOf(p, ref) : undefined;
  return d && !d.stale ? { text: d.text, ...(d.spans?.length ? { spans: d.spans } : {}) } : undefined;
}

/** Writes a package's description of an item where the project has none of its own (one a person wrote here stays). */
export function describeImported(p: Project, i: { kind: string; name: string }, d: Described | undefined): void {
  const ref = d && describedAs(p, i);
  if (!ref || readDescriptions(p)[ref]) return;
  try {
    writeDescription(p, ref, d);
  } catch {
    // what it names is not here (an item left out): nothing to describe
  }
}
