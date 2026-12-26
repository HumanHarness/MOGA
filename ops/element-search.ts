// Where something is used (DP1): search kind element looks through every element of every composition, as grep looks
// through files, for a text or a pattern in any of its fields (a token it takes, a preset it moves with, its
// words); each hit is the element with its path and the fields that matched, so "where is primary used" is one call
// instead of reading every composition.
import type { Project } from './project.ts';
import type { ElementHit } from '../core/element-search.ts';
import { findElement } from '../core/tsx-attr.ts';
import { displayNameOf } from '../core/tsx-values.ts';
import { coded } from '../core/error-code.ts';
import { tsxElements, tsxNames, tsxWhere, type TsxWhere } from './tsx-where.ts';

/** How many elements a search answers with by default. */
const LIMIT = 50;
/** A field's value is cut to this in a hit. */
const SHOWN = 120;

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

const cut = (s: string) => (s.length > SHOWN ? s.slice(0, SHOWN) + '…' : s);

/** Every element (in one composition, or all) with a field that matches q. A
 * composition's own settings (meta: its background, size) count as an element named meta. */
export function searchElements(project: Project, q: string, o: { composition?: string; limit?: number } = {}): ElementHit[] {
  const test = matcher(q);
  const names = tsxNames(project);
  if (o.composition && !names.includes(o.composition)) throw coded('composition/missing', { name: o.composition }, `no composition "${o.composition}"`);
  const out = names.filter((n) => !o.composition || n === o.composition).flatMap((n) => tsxHits(project, n, test));
  return out.slice(0, o.limit ?? LIMIT);
}

/** Tags whose children are the nodes or sound effects of one layer, not elements of their own. */
const HOLDS_NODES = new Set(['Layer', 'Image', 'Video', 'Text', 'Audio']);

/** Each attribute as "name: value", a text without its quotes. */
const fieldsOf = (attrs: Record<string, string>) => Object.entries(attrs).map(([k, v]) => `${k}: ${v.replace(/^"(.*)"$/s, '$1')}`);

/** The elements of a composition written in TSX that match, and its own settings (its background, size) as `meta`: each attribute is a field ("text: Team of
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
