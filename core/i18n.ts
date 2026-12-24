// Translatable text in a document (DP1.5). What a viewer reads: text layers' `text`, and component props the
// kit marks x-m3e-text (labels, titles, messages, label lists). Translations are keyed by the source string
// (locales/<lang>.json: { "source": "translation" }), so a string shared by several layers or assets is
// translated once and renaming a layer never orphans a translation.
import type { Asset, Components, Doc, Layer, PropSchema } from './types.ts';
import { migrate } from './migrate.ts';

export type Messages = Record<string, string>;
/** file: the TSX file the words are in, when not the composition's own (a component's). */
export type Where = { layer?: string; asset?: string; prop: string; file?: string };
/** The translation of `source` in `messages`; none when it has none, or an empty one. Words can be `constructor`. */
export const saidIn = (messages: Messages, source: string): string | undefined => (Object.hasOwn(messages, source) && messages[source]) || undefined;
type Visit = (s: string, where: Where) => string;

// "icon:label" and "icon|headline|supporting" items: the icon name stays, the words translate.
const ICON = /^[a-z0-9-]+$/;
function mapWords(v: string, f: (s: string) => string): string {
  if (v.includes('|')) {
    const [head, ...rest] = v.split('|');
    return [ICON.test(head) ? head : f(head), ...rest.map((p) => (p ? f(p) : p))].join('|');
  }
  const i = v.indexOf(':');
  if (i > 0 && ICON.test(v.slice(0, i))) return v.slice(0, i + 1) + (v.slice(i + 1) ? f(v.slice(i + 1)) : '');
  return v.trim() ? f(v) : v;
}
function mapValue(v: unknown, s: PropSchema | { type: 'string' }, f: (x: string) => string): unknown {
  if (typeof v === 'string') return s.type === 'array' ? (v.trim().startsWith('[') ? JSON.stringify(mapValue(JSON.parse(v), s, f)) : v) : mapWords(v, f);
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? mapWords(x, f) : x));
  return v;
}

// Walk every translatable value of a layer (or an asset, which has the same shape), returning a rewritten copy.
function mapLayer<L extends Layer | Asset>(l: L, base: Asset | undefined, components: Components, where: Omit<Where, 'prop'>, visit: Visit): L {
  const type = l.type || base?.type;
  const tag = String(l.props?.tag ?? base?.props?.tag ?? '');
  const schema = type === 'component' ? components[tag]?.properties : undefined;
  const textual = (name: string): PropSchema | { type: 'string' } | undefined =>
    type === 'text' && name === 'text'
      ? { type: 'string' }
      : schema?.[name]?.['x-m3e-text'] || schema?.[name]?.items?.['x-m3e-text']
        ? schema[name]
        : undefined;
  const f = (prop: string) => (s: string) => visit(s, { ...where, prop });
  const props = { ...l.props } as Record<string, unknown>;
  for (const [k, v] of Object.entries(props)) {
    if (k === 'attrs' && v && typeof v === 'object') {
      props.attrs = Object.fromEntries(Object.entries(v).map(([a, x]) => [a, textual(a) ? mapValue(x, textual(a)!, f(`attrs.${a}`)) : x]));
      continue;
    }
    const name = k.startsWith('attr:') ? k.slice(5) : k;
    const s = textual(name);
    if (s && (k.startsWith('attr:') || type === 'text')) props[k] = mapValue(v, s, f(k));
  }
  const anim = l.anim?.map((seg) => {
    const name = seg.prop.startsWith('attr:') ? seg.prop.slice(5) : seg.prop;
    const s = textual(name);
    if (!s || (type !== 'text' && !seg.prop.startsWith('attr:'))) return seg;
    return { ...seg, from: mapValue(seg.from, s, f(seg.prop)), to: mapValue(seg.to, s, f(seg.prop)) } as typeof seg;
  });
  return { ...l, props, ...(anim ? { anim } : {}) };
}

/** Rewrite every translatable string of a self-contained doc (assets inlined). */
export function mapText(doc: Doc, components: Components, visit: Visit): Doc {
  const assets = doc.assets || {};
  return {
    ...doc,
    assets: Object.fromEntries(Object.entries(assets).map(([n, a]) => [n, mapLayer(a, undefined, components, { asset: n }, visit)])),
    elements: migrate(doc).elements?.map(function each(l: Layer): Layer {
      if (l.type === 'composition' && l.elements) return { ...l, elements: l.elements.map(each) };
      return mapLayer(l, l.use ? assets[l.use] : undefined, components, { layer: l.id }, visit);
    }),
  };
}

/** Every distinct readable string in a doc, with where it appears. */
export function collectText(doc: Doc, components: Components): Map<string, Where[]> {
  const out = new Map<string, Where[]>();
  mapText(doc, components, (s, w) => {
    out.set(s, [...(out.get(s) || []), w]);
    return s;
  });
  return out;
}

/** The doc in another language: strings with a translation are replaced; the rest stay and are returned as missing. */
export function translate(doc: Doc, components: Components, messages: Messages): { doc: Doc; missing: Map<string, Where[]> } {
  const missing = new Map<string, Where[]>();
  const out = mapText(doc, components, (s, w) => {
    const t = saidIn(messages, s);
    if (t) return t;
    missing.set(s, [...(missing.get(s) || []), w]);
    return s;
  });
  return { doc: out, missing };
}

const flat = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim();
/** Translations of words a converted project writes otherwise than its JSON did: `said` answers the one for words as
 * the TSX has them. A line break the converter turned into a space, an "icon:label" and a "a|b|c" kept whole, and a list
 * written as JSON (`["home:Home"]`) are the JSON's strings again; anything else has none. */
export function carried(messages: Messages): (words: string) => { translation: string; of: string[] } | undefined {
  const known = new Map(Object.entries(messages).flatMap(([k, v]) => (v ? [[flat(k), { k, v }] as const] : [])));
  return (words) => {
    const of: string[] = [];
    const missing: string[] = [];
    const f = (s: string) => {
      const hit = known.get(flat(s));
      if (!hit) missing.push(s);
      else of.push(hit.k);
      return hit?.v ?? s;
    };
    const whole = known.get(flat(words));
    if (whole) return { translation: whole.v, of: [whole.k] };
    let list: unknown;
    if (words.trim().startsWith('['))
      try {
        list = JSON.parse(words);
      } catch {
        // words that only start with a bracket
      }
    const translation = Array.isArray(list) ? JSON.stringify(mapValue(list, { type: 'string' }, f)) : mapWords(words, f);
    return of.length && !missing.length ? { translation, of } : undefined;
  };
}
