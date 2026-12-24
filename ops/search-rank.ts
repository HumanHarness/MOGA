// What search finds and in which order (FR1): the hits of the library's kinds that are not compositions or media (tokens,
// components, skills, documents, codebases), and the ranking of every hit against the words asked. A word
// matches as itself or as a word of its editing group (search-words.ts); when nothing holds every word whole, what holds
// most of them comes back, a run of Chinese read as the words in it. A word in a name or title counts for more than one
// in the detail, and that more than one inside (a composition's element text) or in a folder; the library's things come
// before what was said or done about them. scripts/bench-search.ts measures it.
import type { Project } from './project.ts';
import { codebases } from './codebases.ts';
import { matching, partly, type Source } from './search-index.ts';
import type { SaidMoment } from '../core/element-search.ts';
import { normalize, normalScore, pinyinForms } from './search-text.ts';
import { alternatives, colourWords, pieces } from './search-words.ts';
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
  /** A moment said (kind said): what says it, the file (or, for a caption, the composition) and its seconds there. */
  moment?: SaidMoment;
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

/** Tokens by id, name and value (a colour also by its hue), components, skills and codebases, of the kinds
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

/** Hits that change together, with a stamp that changes when they do (search-said.ts: a transcript's lines). */
export type HitSource = { source: string; stamp: string; hits: Hit[] };

/** The hits of the sources by key, made again when any source's hits are another array (search-said.ts makes a new
 * one when a source is read again: its lines, or the file's name or path, changed). Not by stamp: a stamp is of the
 * lines only, and a hit also says where its file is, so a file moved or a copy of the project would answer with
 * another's paths. */
let byKey: { of: Hit[][]; hits: Map<string, Hit> } | undefined;
function hitsByKey(sources: HitSource[], keyOf: (h: Hit) => string): Map<string, Hit> {
  const same = byKey && byKey.of.length === sources.length && sources.every((x, k) => x.hits === byKey!.of[k]);
  if (!same) byKey = { of: sources.map((x) => x.hits), hits: new Map(sources.flatMap((x) => x.hits.map((h) => [keyOf(h), h] as const))) };
  return byKey!.hits;
}

/** Each hit's fields as scored (normalized, their length, their pinyin forms once asked for), kept with the hit: a hit
 * kept between searches (search-said.ts keeps each line's) works them out once. 120,000 lines said outnumber
 * pinyinForms' own cache, and a word with a Latin alternative (镜头, shot) worked out the pinyin of every line it found
 * again on each search: 0.4 s for 40,000 lines. */
type Kept = { field: string; normal: string; length: number; forms?: string[] };
const kept = new WeakMap<Hit, Kept[]>();
function keptOf(h: Hit, k: number, field: string): Kept {
  let all = kept.get(h);
  if (!all) kept.set(h, (all = []));
  const had = all[k];
  if (had?.field === field) return had;
  return (all[k] = { field, normal: normalize(field), length: [...field].length });
}

/** Which hits the words find, and how to order them: share (2 when every word is held whole, else how much of them)
 * first, then score. The hits of `sources` are looked through by the index, which passes over a source that did not
 * change, and only the ones found come back, in `more`: a search at 120,000 lines said does not go through each. */
export async function rank(scope: string, all: Hit[], terms: string[], fieldsOf: (h: Hit) => string[], keyOf: (h: Hit) => string, sources?: HitSource[]) {
  const alts = terms.map(alternatives);
  const asked = alts.map((ws) => ws.map((w) => ({ normal: normalize(w), length: [...w].length })));
  const wordScore = (h: Hit, ws: { normal: string; length: number }[]) => {
    const fields = fieldsOf(h).map((f, k) => keptOf(h, k, f));
    let best = 0;
    ws.forEach((w, a) =>
      fields.forEach((f, k) => {
        const v = normalScore(f.normal, w.normal, () => (f.forms ??= pinyinForms(f.field)));
        // in a name or title, the more of it the word is, the closer: 转场 in 形状转场 before a long note
        const close = v && k < 3 ? (2 * w.length) / Math.max(f.length, 1) : 0;
        best = Math.max(best, (v + close) * weight(k) * (a ? 0.75 : 1));
      }),
    );
    return best;
  };
  const docs = all.map((h) => ({ key: keyOf(h), fields: fieldsOf(h) }));
  const indexed: Source[] | undefined = sources?.map((x) => ({
    source: x.source,
    stamp: x.stamp,
    docs: () => x.hits.map((h) => ({ key: keyOf(h), fields: fieldsOf(h) })),
  }));
  const whole = await matching(scope, docs, alts, indexed);
  const part =
    terms.length && !whole.size
      ? await partly(
          scope,
          docs,
          terms.map((t) => pieces(t).map(alternatives)),
          undefined,
          indexed,
        )
      : new Map<string, number>();
  const of = sources?.length ? hitsByKey(sources, keyOf) : undefined;
  const more = of ? [...new Set([...whole, ...part.keys()])].flatMap((k) => of.get(k) ?? []) : [];
  return {
    more,
    found: (h: Hit) => whole.has(keyOf(h)) || part.has(keyOf(h)),
    score: (h: Hit) => (asked.reduce((s, ws) => s + wordScore(h, ws), 0) || 1) * (PRIOR[h.kind] ?? 1),
    share: (h: Hit) => (whole.has(keyOf(h)) ? 2 : (part.get(keyOf(h)) ?? 0)),
  };
}
