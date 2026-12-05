// An element's main colours, read from its props as the stage resolves them (tokens to their value in the theme shown),
// never from its pixels: what the Studio's element list and toolbar chips show as dots after a name, so a row says which
// element on the frame it is. In order: a text's colour; a shape's fill, then its stroke; any other colour prop (a
// background, a component's colour props in `attrs` or `"attr:<prop>"`); each stop of a gradient. At most COLORS_MAX,
// the same colour once. An element with none (an image, a video, a code or HTML element, a nested composition, a sound)
// has none: its pixels would say, but reading them costs a paint per element.

/** At most this many: more would not read as dots after a name. */
export const COLORS_MAX = 3;

/** The props read first, in this order; then any other prop whose value is a colour. */
const FIRST = ['color', 'fill', 'stroke', 'background', 'textColor'];
/** Props that are never a colour of the element itself (its words, its source, where it is). */
const SKIP = new Set(['text', 'src', 'tag', 'd', 'font', 'align', 'composition']);
/** Kinds whose look is not in their props. */
const NONE = new Set(['image', 'video', 'audio', 'code', 'html', 'composition', 'adjustment']);

/** A colour written in CSS: hex, rgb()/rgba(), hsl()/hsla(), oklch()/oklab(). */
const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|(?:rgba?|hsla?|oklch|oklab)\([^()]*\)/gi;
const TOKEN = /\{[^{}]+\}/g;

/** Whether a colour shows at all: transparent, or an alpha of 0, does not. */
function shows(c: string): boolean {
  const s = c.toLowerCase();
  if (/^#[0-9a-f]{8}$/.test(s)) return !s.endsWith('00');
  if (/^#[0-9a-f]{4}$/.test(s)) return !s.endsWith('0');
  const alpha = /(?:,|\/)\s*(0(?:\.0+)?|0?\.0+|0%)\s*\)$/.exec(s);
  return !alpha;
}

/** The colours a value holds, in order: a colour, a token naming one, or a gradient's stops (each a colour or a token). */
export function colorsIn(v: unknown, token: (ref: string) => unknown): string[] {
  if (typeof v !== 'string') return [];
  const s = v.replace(TOKEN, (ref) => {
    const r = token(ref);
    return typeof r === 'string' ? r : '';
  });
  return (s.match(COLOR) ?? []).filter(shows);
}

/** An element's main colours, at most `max`, from its props. `token` resolves `{path}` in the theme shown. */
export function elementColors(el: { type: string; props: Record<string, unknown> }, token: (ref: string) => unknown, max = COLORS_MAX): string[] {
  if (NONE.has(el.type)) return [];
  const p = el.props ?? {};
  const out: string[] = [];
  const add = (v: unknown) => {
    for (const c of colorsIn(v, token)) {
      if (out.length >= max) return;
      if (!out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c);
    }
  };
  for (const k of FIRST) add(p[k]);
  for (const [k, v] of Object.entries(p)) if (!FIRST.includes(k) && !SKIP.has(k) && !k.startsWith('param:') && typeof v === 'string') add(v);
  // a component's props, as its element sets them (attrs, then "attr:<prop>" keyed over them)
  const attrs = p.attrs;
  if (attrs && typeof attrs === 'object') for (const v of Object.values(attrs as Record<string, unknown>)) add(v);
  return out;
}
