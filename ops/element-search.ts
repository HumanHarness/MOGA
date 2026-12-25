// Where something is used (DP1): search kind element looks through every element of every composition, as grep looks
// through files, for a text or a pattern in any of its fields (a token it takes, a preset it moves with, an asset it
// uses, its words), and through the asset it uses; each hit is the element with its JSON Patch path and the fields that
// matched, so "where is primary used" is one call instead of reading every composition and asset.
import { MG, type Project } from './project.ts';
import type { ElementHit } from '../core/element-search.ts';
import { layersOf } from '../core/core.ts';
import type { Doc, Layer } from '../core/types.ts';
import { isTrackComposition } from '../core/tracks.ts';
import { findElement } from '../core/tsx-attr.ts';
import { displayNameOf } from '../core/tsx-values.ts';
import { tsxElements, tsxNames, tsxWhere, type TsxWhere } from './tsx-where.ts';

/** How many elements a search answers with by default. */
const LIMIT = 50;
/** A field's value is cut to this in a hit. */
const SHOWN = 120;

/** A track of the timeline: every element showing the same thing, with when each part is on screen. */
/** A group's own look (its colour label and icon), for an element with elements of its own. */
export const groupOf = (l: Pick<Layer, 'elements' | 'label' | 'icon'> | undefined): { group?: { label?: string; icon?: string } } =>
  l && Array.isArray(l.elements) ? { group: { ...(l.label ? { label: l.label } : {}), ...(l.icon ? { icon: l.icon } : {}) } } : {};

/** q as a test on text: /pattern/flags is a regular expression; anything else is the text itself, any case. */
export function matcher(q: string): (s: string) => boolean {
  const re = /^\/(.+)\/([a-z]*)$/s.exec(q.trim());
  if (re) {
    let r: RegExp;
    try {
      r = new RegExp(re[1], re[2].replace(/[gy]/g, ''));
    } catch (e) {
      throw new Error(`q ${q} is not a regular expression: ${(e as Error).message}`);
    }
    return (s) => r.test(s);
  }
  const want = q.trim().toLowerCase();
  if (!want) throw new Error('search kind element needs q: the text to find (or /pattern/)');
  return (s) => s.toLowerCase().includes(want);
}

/** Each leaf of a value as "a.b.c: value", nested elements left out (they are elements of their own). */
function leaves(v: unknown, at: string, out: string[]): string[] {
  if (v && typeof v === 'object') {
    for (const [k, x] of Array.isArray(v) ? v.entries() : Object.entries(v))
      if (!(at === '' && k === 'elements')) leaves(x, at ? `${at}.${k}` : String(k), out);
  } else if (v !== undefined) out.push(`${at}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  return out;
}

const cut = (s: string) => (s.length > SHOWN ? s.slice(0, SHOWN) + '…' : s);

/** Every element (in one composition, or all) with a field that matches q, in its own fields or its asset's. A
 * composition's own settings (meta: its background, size) count as an element named meta at path /meta. */
export function searchElements(project: Project, q: string, o: { composition?: string; limit?: number } = {}): ElementHit[] {
  const test = matcher(q);
  const assets = project.assets();
  const fromAsset = new Map<string, string[]>();
  const assetMatches = (use: string) => {
    // what an element takes from its asset; the asset's own preview (how the library shows it) is not on screen
    if (!fromAsset.has(use)) fromAsset.set(use, assets[use] ? leaves(assets[use], '', []).filter((l) => !l.startsWith('preview.') && test(l)) : []);
    return fromAsset.get(use)!;
  };
  const out: ElementHit[] = [];
  const json = project.list('compositions');
  const names = o.composition ? (json.includes(o.composition) || !tsxNames(project).includes(o.composition) ? [o.composition] : []) : json;
  for (const composition of names) {
    const doc = MG.migrate(project.get('compositions', composition) as Doc);
    // when each element and nested composition shows, so a hit says where in the film it is without a read
    const span = new Map<string, string>();
    try {
      const c = project.compiled({ composition });
      const fix = (v: number) => +v.toFixed(3);
      for (const g of c.groups) if (g.id) span.set(g.id, `${fix(g.start)}–${fix(g.end)}s`);
      for (const l of layersOf(c)) span.set(l.id, `${fix(l.start)}–${fix(l.end)}s`);
    } catch {
      // one that does not compile is still searched, without times
    }
    const clips = isTrackComposition(doc);
    const meta = leaves(doc.meta ?? {}, 'meta', []).filter(test);
    if (meta.length) out.push({ kind: 'element', composition, id: 'meta', path: '/meta', matched: meta.map(cut) });
    const walk = (ls: Layer[], base: string, parent?: string) =>
      ls.forEach((l, k) => {
        const path = `${base}/${k}`;
        const own = leaves(l, '', []).filter(test);
        const via = typeof l.use === 'string' ? assetMatches(l.use).map((m) => `asset ${l.use}: ${m}`) : [];
        const text = (l.props as { text?: unknown } | undefined)?.text;
        if (own.length || via.length)
          out.push({
            kind: 'element',
            composition,
            id: l.id,
            ...(l.name ? { name: l.name } : {}),
            ...(typeof l.type === 'string' ? { type: l.type } : {}),
            ...(l.type === 'composition' && typeof l.props?.composition === 'string' ? { shows: l.props.composition } : {}),
            ...groupOf(l),
            path,
            ...(parent ? { in: parent } : {}),
            ...(clips && !parent ? { clip: true as const } : {}),
            ...(span.has(l.id) ? { time: span.get(l.id) } : {}),
            ...(typeof text === 'string' && text ? { text: cut(text) } : {}),
            matched: [...own, ...via].map(cut),
          });
        if (Array.isArray(l.elements)) walk(l.elements, `${path}/elements`, l.id);
      });
    walk(doc.elements ?? [], '/elements');
  }
  for (const composition of tsxNames(project)) {
    if (json.includes(composition) || (o.composition && o.composition !== composition)) continue;
    out.push(...tsxHits(project, composition, test));
  }
  return out.slice(0, o.limit ?? LIMIT);
}

/** Tags whose children are the nodes or sound effects of one layer, not elements of their own. */
const HOLDS_NODES = new Set(['Layer', 'Image', 'Video', 'Text', 'Audio']);

/** Each attribute as "name: value", a text without its quotes. */
const fieldsOf = (attrs: Record<string, string>) => Object.entries(attrs).map(([k, v]) => `${k}: ${v.replace(/^"(.*)"$/s, '$1')}`);

/** The elements of a composition written in TSX that match, and its own settings (its background, size) as `meta`, as for JSON: each attribute is a field ("text: Team of
 * Bots"), its path the ids from the composition down. A layer's nodes are not elements: the graph finds those. */
function tsxHits(project: Project, composition: string, test: (s: string) => boolean): ElementHit[] {
  let w: TsxWhere | null;
  try {
    w = tsxWhere(project, composition);
  } catch {
    return []; // one that does not parse is not searched; read_tsx says why
  }
  if (!w) return [];
  const root = w.tree.root[0]!;
  const tracks = root.attrs.timeline === '"tracks"';
  const all = tsxElements(w);
  const byRef = new Map(all.map((e) => [e.ref, e]));
  const compositions = new Map(tsxNames(project).map((n) => [`compositions/${n}.tsx`, n]));
  const set = fieldsOf(root.attrs).filter(test);
  const settings: ElementHit[] = set.length ? [{ kind: 'element', composition, id: 'meta', path: `/${root.id}`, matched: set.map(cut) }] : [];
  const hits = all.flatMap((e): ElementHit[] => {
    const up = byRef.get(e.ref.split('/').slice(0, -1).join('/'));
    if (up && HOLDS_NODES.has(up.tag)) return [];
    const f = findElement((e.in ?? w).tree, e.path.slice(1).join('/'));
    if ('why' in f) return [];
    const fields = [`id: ${f.el.id}`, ...fieldsOf(f.el.attrs)];
    const own = fields.filter(test);
    if (!own.length) return [];
    const parent = e.ref.split('/').at(-2);
    const text = f.el.attrs.text?.replace(/^"(.*)"$/s, '$1');
    const name = displayNameOf(f.el);
    const shows = e.src && compositions.get(e.src);
    return [
      {
        kind: 'element',
        composition,
        id: e.in ? e.ref : e.name,
        ...(name ? { name } : {}),
        // the composition it places: drawn with that one's icon and colour; a component's tag stays its type
        ...(shows ? { type: 'composition', shows } : { type: e.tag.toLowerCase() }),
        path: `/${root.id}/${e.ref}`,
        ...(e.in ? { file: e.in.file } : {}),
        ...(parent && up?.tag !== 'Track' ? { in: parent } : {}),
        // on a track of a track composition: the timeline shows it as a clip
        ...(tracks && (!up || up.tag === 'Track') ? { clip: true as const } : {}),
        time: `${e.start}–${e.end}s`,
        ...(text ? { text: cut(text) } : {}),
        matched: own.map(cut),
      },
    ];
  });
  return [...settings, ...hits];
}
