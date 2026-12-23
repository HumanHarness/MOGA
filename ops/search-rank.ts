// What search finds and in which order (FR1): the hits of the library's kinds that are not compositions or media (tokens,
// components, skills, websites, documents, codebases), and the ranking of every hit against the words asked. A word
// matches as itself or as a word of its editing group (search-words.ts); when nothing holds every word whole, what holds
// most of them comes back, a run of Chinese read as the words in it. A word in a name or title counts for more than one
// in the detail, and that more than one inside (a composition's element text) or in a folder; the library's things come
// before what was said or done about them. scripts/bench-search.ts measures it.
import type { Project } from './project.ts';
import { codebases } from './codebases.ts';
import { matching, partly } from './search-index.ts';
import { textScore } from './search-text.ts';
import { alternatives, colourWords, pieces } from './search-words.ts';
import { listSites } from './sites.ts';
import { listDocuments, wordsOf } from './documents.ts';
import * as tokens from './tokens.ts';

/** One thing search can find. */
export type Hit = {
  kind: string;
  id: string;
  title: string;
  address: string;
  detail?: string;
  verdict?: string;
  tags?: string[];
  scores?: Record<string, number>;
  ref?: string;
  /** More words it is found by, not shown. */
  words?: string[];
};

/** The ref a hit is opened with (lookup) and named by on a change (basis). */
export const refOf = (h: Hit) =>
  h.kind === 'example'
    ? `feedback:${h.id}`
    : h.kind === 'composition'
      ? `composition:${h.id}`
      : h.kind === 'reference' || h.kind === 'media'
        ? `${h.kind}:${h.id}`
        : h.kind === 'said' && !h.address.startsWith('media:')
          ? `composition:${h.id}`
          : h.address;

/** Tokens by id, name and value (a colour also by its hue), components, skills, websites and codebases, of the kinds
 * wanted. said: what describe wrote of a ref, its one line and its words. */
export function libraryHits(
  ctx: { project: Project; chats: { skills(): { name: string; description?: string }[] } },
  want: (k: string) => boolean,
  said: (ref: string) => { line: string; words: string[] },
): Hit[] {
  return [
    ...(want('token') ? tokens.leaves(tokens.readOwn(ctx.project)) : []).map(([k, n]) => {
      const { name } = (n.$extensions ?? {}) as { name?: unknown };
      const v = typeof n.$value === 'string' || typeof n.$value === 'number' ? String(n.$value) : JSON.stringify(n.$value);
      const label = typeof name === 'string' && name ? name : undefined;
      return {
        kind: 'token',
        id: k,
        title: label ?? k,
        address: `token:${k}`,
        detail: [String(n.$type ?? ''), v, ...(label ? [k] : []), ...(typeof n.$description === 'string' ? [n.$description] : [])].filter(Boolean).join(' · '),
        words: n.$type === 'color' && typeof n.$value === 'string' ? colourWords(n.$value) : [],
      };
    }),
    ...(want('component') ? Object.entries(ctx.project.components()) : []).map(([tag, c]) => {
      const ds = said(`component:${tag}`);
      return { kind: 'component', id: tag, title: c.title || tag, address: `component:${tag}`, detail: ds.line || (c.description ?? ''), words: ds.words };
    }),
    ...(want('skill') ? ctx.chats.skills() : []).map((k) => ({
      kind: 'skill',
      id: k.name,
      title: '/' + k.name,
      address: `skill:${k.name}`,
      detail: k.description ?? '',
    })),
    ...(want('site') ? listSites(ctx.project.dir) : []).map((w) => ({
      kind: 'site',
      id: w.name,
      title: w.title || w.name,
      address: `site:${w.name}`,
      detail: w.url,
    })),
    // a document by its title and outline, and by every word in it
    ...(want('document') ? listDocuments(ctx.project.dir) : []).map((d) => ({
      kind: 'document',
      id: d.name,
      title: d.title,
      address: `document:${d.name}`,
      detail: [
        d.format.toUpperCase(),
        d.pages ? `${d.pages} pages` : '',
        d.outline
          .slice(0, 8)
          .map((h) => h.title)
          .join(' · '),
      ]
        .filter(Boolean)
        .join(' · '),
      words: [d.outline.map((h) => h.title).join('\n'), wordsOf(ctx.project.dir, d.name)],
    })),
    ...(want('codebase') ? codebases(ctx.project.config) : []).map((c) => ({
      kind: 'codebase',
      id: c.name,
      title: c.name,
      address: `codebase:${c.name}`,
      detail: c.path,
    })),
  ];
}

/** The things a note, rule or step of the history is about come before it. */
const PRIOR: Record<string, number> = { example: 0.8, rule: 0.7, commit: 0.5 };
/** fieldsOf: a hit's name, title and address first, then its detail, then the rest. */
const weight = (k: number) => (k < 3 ? 1 : k === 3 ? 0.6 : 0.4);

/** Which hits the words find, and how to order them: share (2 when every word is held whole, else how much of them)
 * first, then score. */
export async function rank(scope: string, all: Hit[], terms: string[], fieldsOf: (h: Hit) => string[], keyOf: (h: Hit) => string) {
  const alts = terms.map(alternatives);
  const wordScore = (h: Hit, ws: string[]) =>
    Math.max(
      ...ws.map((w, a) =>
        Math.max(
          ...fieldsOf(h).map((f, k) => {
            const v = textScore(f, w);
            // in a name or title, the more of it the word is, the closer: 转场 in 形状转场 before a long note
            const close = v && k < 3 ? (2 * [...w].length) / Math.max([...f].length, 1) : 0;
            return (v + close) * weight(k) * (a ? 0.75 : 1);
          }),
        ),
      ),
    );
  const docs = all.map((h) => ({ key: keyOf(h), fields: fieldsOf(h) }));
  const whole = await matching(scope, docs, alts);
  const part =
    terms.length && !whole.size
      ? await partly(
          scope,
          docs,
          terms.map((t) => pieces(t).map(alternatives)),
        )
      : new Map<string, number>();
  return {
    found: (h: Hit) => whole.has(keyOf(h)) || part.has(keyOf(h)),
    score: (h: Hit) => (alts.reduce((s, ws) => s + wordScore(h, ws), 0) || 1) * (PRIOR[h.kind] ?? 1),
    share: (h: Hit) => (whole.has(keyOf(h)) ? 2 : (part.get(keyOf(h)) ?? 0)),
  };
}
