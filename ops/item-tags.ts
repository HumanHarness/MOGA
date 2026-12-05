// An item's tags as everyone sees them (DP1): the ones put on it (organize.ts keeps them beside where it is filed)
// and the ones its description gives (descriptions.ts), one list, each written as tags.ts writes a tag. What the
// library shows on a row, what search finds it by, and what a package it goes into carries.
import { describedRef, readDescriptions, type Description } from './descriptions.ts';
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
    return normaliseTags([...(own[keyOf(i as Item)] ?? []), ...((d && said?.[d]?.tags) ?? [])], Infinity);
  };
}
