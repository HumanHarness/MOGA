// The values a tuned prop can take when it is one of a few: a font, a fit, an alignment, an easing curve, a design token
// (a colour role with its swatch, a spring), or a component prop its schema gives an enum. Each by a name a person reads in
// their language, never as written in the file ({md.sys.color.tertiary-fixed} reads 第三色 固定).
import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import type { PickerItem } from '../ui/select';

type Token = { ref: string; type: string; value: unknown; dark?: unknown };
type PropSchema = { type?: string; description?: string; enum?: string[] };

/** A word of the Studio's for a key, or the fallback when it has none. */
export const word = (key: string, fallback: string) => {
  const said = tr(key as Parameters<typeof tr>[0]);
  return !said || said.endsWith(key) ? fallback : said;
};

const ENUMS: Record<string, string[]> = {
  font: ['sans', 'serif', 'mono', 'flex'],
  fit: ['contain', 'cover', 'fill'],
  align: ['left', 'center', 'right'],
  textAlign: ['left', 'center', 'right'],
};
const FAMILIES = ['Sine', 'Quad', 'Cubic', 'Quart', 'Quint', 'Expo', 'Circ', 'Back', 'Elastic', 'Bounce'];
const EASES = ['linear', ...['out', 'inOut', 'in'].flatMap((t) => FAMILIES.map((f) => t + f))];

let asked = false;
const tokens = signal<Token[] | null>(null);
/** The project's design tokens, asked for once. */
function tokenList() {
  if (!asked) {
    asked = true;
    op<Token[]>('list_tokens')
      .then((all) => tokens.set(all))
      .catch(() => (asked = false));
  }
  return tokens();
}

const schemas = new Map<string, ReturnType<typeof signal<Record<string, PropSchema> | null>>>();
/** A component element's prop schemas, by the composition and the element: its tag first, then its schema. */
export function schemaOf(composition: string, element: string) {
  const key = `${composition}/${element}`;
  let s = schemas.get(key);
  if (!s) {
    s = signal<Record<string, PropSchema> | null>(null);
    schemas.set(key, s);
    const got = s;
    void op<{ element?: { props?: { tag?: string } } }>('get_composition', { name: composition, element })
      .then((r) => {
        const tag = r.element?.props?.tag;
        return tag ? op<{ properties?: Record<string, PropSchema> }>('list_components', { tag }) : null;
      })
      .then((c) => c?.properties && got.set(c.properties))
      .catch(() => undefined);
  }
  return s();
}

/** A component prop as a key (attr:kind, or kind under props.attrs), else null. */
export const attrOf = (path: string, key: string) => (key.startsWith('attr:') ? key.slice(5) : /\/attrs\/[^/]+$/.test(path) ? key : null);

/** A colour role in words: its own when the Studio has one, else made of its parts (tertiary-fixed-dim → 第三色 固定 暗). */
export function colorTitle(role: string) {
  const own = word(`call.color.${role}`, '');
  if (own) return own;
  const parts = role.split('-');
  const on = parts.includes('on');
  const words = parts.filter((p) => p !== 'on').map((p) => word(`call.color.${p}`, '') || word(`call.color_part.${p}`, p));
  return on ? `${words.join(' ')} · ${word('call.color_part.on', 'on')}` : words.join(' ');
}
/** What an easing curve is called: linear, or its direction and family (缓入缓出 · Cubic). */
function easeTitle(name: string) {
  if (name === 'linear') return word('call.choice.linear', name);
  const m = /^(inOut|outIn|in|out)(.*)$/.exec(name);
  return m ? `${word(`call.choice.${m[1]}`, m[1]!)} · ${m[2]}` : name;
}
/** A token by name: a colour role, a spring by its style and speed, else its last words. */
export function tokenTitle(ref: string) {
  const path = ref.replace(/^\{|\}$/g, '').split('.');
  if (path[0] === 'md' && path[2] === 'color') return colorTitle(path.slice(3).join('.'));
  const spring = path.indexOf('spring');
  if (spring >= 0) return [word('call.choice.spring', 'spring'), ...path.slice(spring + 1).map((p) => word(`call.choice.${p}`, p))].join(' · ');
  return path.slice(-2).join(' · ');
}
const isToken = (v: unknown): v is string => typeof v === 'string' && /^\{[^{}]+\}$/.test(v);
const swatch = (t: Token) => (t.type === 'color' && typeof t.value === 'string' ? t.value : undefined);
const tokenItem = (t: Token): PickerItem => ({ value: t.ref, title: tokenTitle(t.ref), ...(swatch(t) ? { swatch: swatch(t) } : {}) });

/** Whether a prop is one of a few values, without waiting for anything: a token, an easing, a known enum, a component prop. */
export const choosable = (path: string, key: string, v: unknown) =>
  typeof v === 'string' && (isToken(v) || key === 'ease' || key in ENUMS || attrOf(path, key) !== null);

/** The values a prop can take, the one it has among them; null when it is free text after all (a component prop with no
 * enum). */
export function choicesOf(path: string, key: string, v: unknown, schema: Record<string, PropSchema> | null | undefined): PickerItem[] | null {
  if (typeof v !== 'string') return null;
  const all = tokenList();
  let items: PickerItem[] | null = null;
  if (key === 'ease') {
    const springs = (all ?? []).filter((t) => t.type === 'spring' && t.ref.startsWith('{md.sys.motion.spring'));
    items = [...springs.map(tokenItem), ...EASES.map((e) => ({ value: e, title: easeTitle(e) }))];
  } else if (isToken(v)) {
    const mine = all?.find((t) => t.ref === v);
    const group = v
      .replace(/^\{|\}$/g, '')
      .split('.')
      .slice(0, 3)
      .join('.');
    items = mine ? all!.filter((t) => t.type === mine.type && t.ref.slice(1).startsWith(group)).map(tokenItem) : [];
  } else if (ENUMS[key]) items = ENUMS[key].map((e) => ({ value: e, title: word(`call.choice.${e}`, e) }));
  else {
    const attr = attrOf(path, key);
    const e = attr ? schema?.[attr]?.enum : undefined;
    if (e?.length) items = e.map((x) => ({ value: x, title: x }));
    else if (attr) return null;
  }
  if (!items) return null;
  if (!items.some((i) => i.value === v)) {
    const t = all?.find((x) => x.ref === v);
    items.unshift(t ? tokenItem(t) : { value: v, title: isToken(v) ? tokenTitle(v) : key === 'ease' ? easeTitle(v) : v });
  }
  return items;
}
