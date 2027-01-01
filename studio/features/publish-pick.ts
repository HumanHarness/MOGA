// What of the library can go to the Marketplace from an item's own menu, kept free of the UI so it is tested on its own
// (test/publish-pick.test.ts): a project component alone is its own package, anything else (or several picked) is a
// bundle of exactly those items (hub_publish { items }), and what a bundle leaves out is said with why.

import { isSourceComponent, type Kind } from '../../core/library.ts';
import { tabComposition } from './history-list.ts';

/** The parts of a library row (assets-library.ts Row) this reads; no import, so Node tests it without the Studio. */
export type Picked = { kind: Kind; name: string; title: string; detail: string; tags: string[]; project?: unknown };

/** The library kinds a bundle carries (ops/bundles.ts contentsOf): a colour look is a media row under media/luts/. */
const BUNDLED = new Set(['composition', 'component', 'skill', 'rule', 'token', 'media']);
/** MOGA's own skills, those a package brought and the rules a style brings show in the library, and are not this
 * project's to publish (their detail says so, as the server writes it). */
const NOT_OWN = /^(技能 · (MOGA 自带|来自素材包)|规则 · 风格)/;
export const publishable = (r: { kind: string; detail?: string; project?: unknown }) =>
  !r.project && !isSourceComponent(r) && BUNDLED.has(r.kind) && !NOT_OWN.test(r.detail ?? '');

/** How the menu publishes what it acts on: one project component as its own package, else a bundle of the rows when
 * any of them can go in one (null: the menu offers nothing). */
export const publishWay = (rows: { kind: string; detail?: string; project?: unknown }[]): 'component' | 'items' | null =>
  !rows.some(publishable) ? null : rows.length === 1 && rows[0]!.kind === 'component' ? 'component' : 'items';

/** The library item a preview tab shows, when it is one a bundle can carry: a composition, a media file, or a skill or
 * rule read as text (a doc tab, "<kind>:<name>"). */
export function tabItem(t: { kind: string; name: string; only?: string }): { kind: 'composition' | 'media' | 'skill' | 'rule'; name: string } | null {
  if (t.kind === 'media') return { kind: t.kind, name: t.name };
  const composition = !t.only && tabComposition(t);
  if (composition) return { kind: 'composition', name: composition };
  const m = t.kind === 'doc' ? /^(skill|rule):(.+)$/.exec(t.name) : null;
  return m ? { kind: m[1] as 'skill' | 'rule', name: m[2]! } : null;
}

/** How many of a row's detail words (as the server writes it, kind first) come before its description. */
const LEAD: Record<string, number | undefined> = { component: 2, skill: 2, rule: 3 };
/** A row's own description, from its detail: a component's schema, a skill's front matter, a rule's because. */
export function descriptionOf(r: { kind: string; detail: string }): string {
  const lead = LEAD[r.kind];
  // a rule says where it comes from and its bound (or its file) before its because
  return lead ? r.detail.split(' · ').slice(lead).join(' · ') : '';
}

/** A package name from the picked rows: the first one whose name or title reads as one in Latin letters. */
export function nameOf(rows: { name: string; title: string }[]): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/^media\/(luts\/)?/, '')
      .replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  for (const r of rows) for (const s of [r.name, r.title]) if (/^[\x20-\x7e]+$/.test(s) && slug(s)) return slug(s).slice(0, 64);
  return '';
}

/** The tags the rows share most, as a package carries at most eight. */
export function sharedTags(rows: { tags: string[] }[]): string[] {
  const count = new Map<string, number>();
  for (const r of rows) for (const t of new Set(r.tags)) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([t]) => t);
}

/** Why a bundle leaves an item out, as a key of publish.skip_*: from its kind and the server's reason. */
export type LeftOut = 'composition_name' | 'builtin_skill' | 'style_rule' | 'kit_token' | 'gone' | 'media_name' | 'kind';
export function leftOutWhy(x: { kind: string; why: string }): LeftOut {
  if (x.why.startsWith('its name: a package names compositions')) return 'composition_name';
  if (/MOGA's own skill/.test(x.why)) return 'builtin_skill';
  if (/comes with the style/.test(x.why)) return 'style_rule';
  if (/kit token/.test(x.why)) return 'kit_token';
  if (/is gone/.test(x.why)) return 'gone';
  if (x.why.startsWith('its file name')) return 'media_name';
  return 'kind';
}

/** What is left out, grouped by why, each item by the name a person knows it by. */
export function leftOutGroups(skipped: { kind: string; name: string; why: string }[]): { why: LeftOut; items: string[] }[] {
  const by = new Map<LeftOut, string[]>();
  for (const x of skipped) by.set(leftOutWhy(x), [...(by.get(leftOutWhy(x)) ?? []), x.name.replace(/^media\//, '')]);
  return [...by].map(([why, items]) => ({ why, items }));
}
