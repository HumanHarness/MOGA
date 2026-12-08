// Where something is used (DP1): search kind element looks through every element of every composition, as grep looks
// through files, for a text or a pattern in any of its fields (a token it takes, a preset it moves with, an asset it
// uses, its words), and through the asset it uses; each hit is the element with its JSON Patch path and the fields that
// matched, so "where is primary used" is one call instead of reading every composition and asset.
import { MG, type Project } from './project.ts';
import { layersOf } from '../core/core.ts';
import type { Doc, Layer } from '../core/types.ts';

/** How many elements a search answers with by default. */
const LIMIT = 50;
/** A field's value is cut to this in a hit. */
const SHOWN = 120;

export type ElementHit = {
  kind: 'element';
  composition: string;
  id: string;
  name?: string;
  /** Its kind (text, image, rect, video, composition…), so a hit can be drawn as the timeline draws its track. */
  type?: string;
  /** The composition a composition element shows, so a hit takes that composition's icon and colour. */
  shows?: string;
  /** A group (an inline composition): its own colour label and icon, when it has them. */
  group?: { label?: string; icon?: string };
  /** Its JSON Patch path in the composition (what patch_composition and edit_elements take). */
  path: string;
  /** The nested composition it is in, when it is in one. */
  in?: string;
  /** When it shows, in seconds on the composition's clock. */
  time?: string;
  /** Its words, when it has some. */
  text?: string;
  /** Where it matched: its own field (props.fill), or one it takes from its asset (asset ctaButton: props.tag). */
  matched: string[];
};

/** A track of the timeline: every element showing the same thing, with when each part is on screen. */
export type Track = {
  track: string;
  asset: string | null;
  composition: string | null;
  type: string;
  /** A component element drawing one of the project's own components: its tag. */
  component?: string;
  /** A group (an inline composition): its own colour label and icon, as a hit has them. */
  group?: { label?: string; icon?: string };
  parts: { in: string; element: string; name?: string; start: number; end: number }[];
};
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
  const names = o.composition ? [o.composition] : project.list('compositions');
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
            ...(span.has(l.id) ? { time: span.get(l.id) } : {}),
            ...(typeof text === 'string' && text ? { text: cut(text) } : {}),
            matched: [...own, ...via].map(cut),
          });
        if (Array.isArray(l.elements)) walk(l.elements, `${path}/elements`, l.id);
      });
    walk(doc.elements ?? [], '/elements');
  }
  return out.slice(0, o.limit ?? LIMIT);
}
