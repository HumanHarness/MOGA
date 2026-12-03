// The values a tuned prop can take when it is one of a few: a font, a fit, an alignment, an easing curve, a design token
// (a colour role with its swatch, a spring), or a component prop its schema gives an enum. Each by a name a person reads in
// their language, never as written in the file ({md.sys.color.tertiary-fixed} reads 第三色 固定).
import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import type { PickerItem } from '../ui/select';
import type { ComboItem } from '../ui/combo';

/** A design token as list_tokens gives it: its value in the scheme and theme asked for, light and dark, whether the
 * project sets it and how many places use it. */
export type Token = {
  ref: string;
  type: string;
  value: unknown;
  dark?: unknown;
  light?: unknown;
  own?: boolean;
  kit?: boolean;
  uses?: number;
  description?: string;
  /** Its name as people call it (品牌红), beside the id layers use. */
  name?: string;
};
type PropSchema = { type?: string; description?: string; enum?: string[] };

/** A word of the Studio's for a key, or the fallback when it has none. */
export const word = (key: string, fallback: string) => {
  const said = tr(key as Parameters<typeof tr>[0]);
  return !said || said.endsWith(key) ? fallback : said;
};

const ENUMS: Record<string, string[]> = {
  fit: ['contain', 'cover', 'fill'],
  align: ['left', 'center', 'right'],
  textAlign: ['left', 'center', 'right'],
};
const FAMILIES = ['Sine', 'Quad', 'Cubic', 'Quart', 'Quint', 'Expo', 'Circ', 'Back', 'Elastic', 'Bounce'];
const EASES = ['linear', ...['out', 'inOut', 'in'].flatMap((t) => FAMILIES.map((f) => t + f))];

const lists = new Map<string, ReturnType<typeof signal<Token[] | null>>>();
/** The project's design tokens in a composition's colour scheme and theme (its seed, variant, light or dark: a token's
 * value is the colour it draws there), asked for once per composition. */
export function tokenList(composition = '') {
  let s = lists.get(composition);
  if (!s) {
    s = signal<Token[] | null>(null);
    lists.set(composition, s);
    const got = s;
    op<Token[]>('list_tokens', composition ? { composition } : {})
      .then((all) => got.set(all))
      .catch(() => lists.delete(composition));
  }
  return s();
}

/** The tokens changed (made, set or deleted, here or by an agent): every list is asked for again. */
export function reloadTokens() {
  for (const [composition, s] of lists)
    void op<Token[]>('list_tokens', composition ? { composition } : {})
      .then((all) => s.set(all))
      .catch(() => undefined);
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

/** A code layer's declared value (add_code's params): what its knob is made of. */
export type ParamSpec = {
  type: 'number' | 'color' | 'boolean' | 'text' | 'choice';
  label?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
};
const params = new Map<string, ReturnType<typeof signal<Record<string, ParamSpec> | null>>>();
/** A code element's declared params, by name (null until read, or when it declares none). */
export function paramsOf(composition: string, element: string) {
  const key = `${composition}/${element}`;
  let s = params.get(key);
  if (!s) {
    s = signal<Record<string, ParamSpec> | null>(null);
    params.set(key, s);
    const got = s;
    void op<{ element?: { props?: { params?: Record<string, ParamSpec> } } }>('get_composition', { name: composition, element })
      .then((r) => r.element?.props?.params && got.set(r.element.props.params))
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
  // one of the project's own goes by its name as written (brand.red)
  const t = lists
    .get('')?.()
    ?.find((x) => x.ref === ref);
  if (t?.name) return t.name;
  if (t?.own && !t.kit) return path.join('.');
  if (path[0] === 'md' && path[2] === 'color') return colorTitle(path.slice(3).join('.'));
  const spring = path.indexOf('spring');
  if (spring >= 0) return [word('call.choice.spring', 'spring'), ...path.slice(spring + 1).map((p) => word(`call.choice.${p}`, p))].join(' · ');
  // a size or a state by what it is for (字号 · headline, 圆角 · large)
  const [group, name] = path.slice(-2);
  return name === undefined ? group! : `${word(`tokens.group_${group}`, group!)} · ${name}`;
}
export const isToken = (v: unknown): v is string => typeof v === 'string' && /^\{[^{}]+\}$/.test(v);
const swatch = (t: Token) => (t.type === 'color' && typeof t.value === 'string' ? t.value : undefined);
const tokenItem = (t: Token): PickerItem => ({ value: t.ref, title: tokenTitle(t.ref), ...(swatch(t) ? { swatch: swatch(t) } : {}) });

/** Whether a prop is one of a few values, without waiting for anything: a token, an easing, a known enum, a component prop. */
export const choosable = (path: string, key: string, v: unknown) =>
  typeof v === 'string' && ((isToken(v) && !v.startsWith('{md.sys.color.')) || key === 'ease' || key in ENUMS || attrOf(path, key) !== null);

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

// --- colours: the design system's as presets, any other as one's own ----------------------------------------------

const COLOR_KEYS = new Set(['color', 'fill', 'stroke', 'background', 'tint', 'glow', 'shadowColor', 'borderColor']);
const CSS_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|hsb\(|oklch\(|oklab\(|lab\(|lch\()/i;
/** Whether a prop is a colour: a colour token, a colour written out, or a colour prop's value. */
export const isColor = (key: string, v: unknown) =>
  typeof v === 'string' && (v.startsWith('{md.sys.color.') || CSS_COLOR.test(v.trim()) || (COLOR_KEYS.has(key) && !isToken(v)));
/** The colour a value is now: a token's (in the composition's scheme and theme), else itself. */
export function colorOf(v: string, composition?: string) {
  // a token not known yet (the tokens are still coming), or no colour a picker reads (none, currentColor): no fill
  const t = isToken(v) ? tokenList(composition)?.find((x) => x.ref === v) : undefined;
  const c = isToken(v) ? (t ? t.value : '') : v;
  return typeof c === 'string' && (CSS_COLOR.test(c.trim()) || (/^[a-z]+$/i.test(c) && !/^(none|currentcolor|inherit|initial|unset)$/i.test(c)))
    ? c
    : 'transparent';
}
/** What a colour is called: a token's role, else the colour as written. */
export const colorName = (v: string) => (isToken(v) ? tokenTitle(v) : v);
// the roles a person picks from, by family, then the neutrals; fixed, dim and the outer surface tiers are the theme's own
const FAMILY_ROLES: [string, string[]][] = [
  ['primary', ['primary', 'on-primary', 'primary-container', 'on-primary-container', 'inverse-primary']],
  ['secondary', ['secondary', 'on-secondary', 'secondary-container', 'on-secondary-container']],
  ['tertiary', ['tertiary', 'on-tertiary', 'tertiary-container', 'on-tertiary-container']],
  ['error', ['error', 'on-error', 'error-container', 'on-error-container']],
];
/** The design system's colours by family, each with the colour it is now and its name; with the token set when it is
 * not among them. */
export function colorPresets(current: string, composition?: string) {
  const all = tokenList(composition) ?? [];
  const byRole = new Map(all.filter((t) => t.ref.startsWith('{md.sys.color.')).map((t) => [t.ref.slice(14, -1), t]));
  const groups = FAMILY_ROLES.map(([family, roles]) => ({
    title: colorTitle(family),
    items: roles
      .map((r) => byRole.get(r))
      .filter((t): t is Token => !!t)
      .map((t) => ({ value: t.ref, color: colorOf(t.ref, composition), title: tokenTitle(t.ref) })),
  }));
  // the neutrals: every other role but the theme's own tiers (fixed, dim, the lowest and brightest surfaces, shadow)
  const taken = new Set(FAMILY_ROLES.flatMap(([, r]) => r));
  groups.push({
    title: colorTitle('surface'),
    items: [...byRole.entries()]
      .filter(([r]) => !taken.has(r) && !/fixed|dim|lowest|bright|shadow/.test(r))
      .map(([, t]) => ({ value: t.ref, color: colorOf(t.ref, composition), title: tokenTitle(t.ref) })),
  });
  // the project's own colours first
  const own = all.filter((t) => t.type === 'color' && t.own && !t.kit);
  if (own.length)
    groups.unshift({
      title: word('tokens.project', 'Project'),
      items: own.map((t) => ({ value: t.ref, color: colorOf(t.ref, composition), title: t.ref.slice(1, -1) })),
    });
  if (isToken(current) && !groups.some((g) => g.items.some((i) => i.value === current)) && byRole.size)
    groups[groups.length - 1]!.items.push({ value: current, color: colorOf(current, composition), title: tokenTitle(current) });
  return groups.filter((g) => g.items.length);
}

// --- fonts: the bundled four, then the ones installed on this machine ---------------------------------------------

const BUNDLED = ['sans', 'serif', 'mono', 'flex'];
let fontsAsked = false;
const fonts = signal<string[]>([]);
/** The fonts a text can take: the four the Studio brings (by name), then this machine's (with where they come from). */
export function fontItems(current: string): ComboItem[] {
  if (!fontsAsked) {
    fontsAsked = true;
    op<{ system: string[] }>('list_fonts')
      .then((r) => fonts.set(r.system))
      .catch(() => (fontsAsked = false));
  }
  const bundled = word('review.font_bundled', 'MOGA');
  const system = word('review.font_system', 'System');
  const project = word('tokens.project', 'Project');
  const own = (tokenList() ?? []).filter((t) => t.type === 'fontFamily');
  const items = [
    ...own.map((t) => ({ value: t.ref, title: t.ref.slice(1, -1), detail: project, font: String(t.value) })),
    ...BUNDLED.map((f) => ({ value: f, title: word(`call.choice.${f}`, f), detail: bundled })),
    ...fonts().map((f) => ({ value: f, title: f, detail: system, font: f })),
  ];
  return items.some((i) => i.value === current) ? items : [{ value: current, title: current, detail: system }, ...items];
}

// --- numbers: the sizes and numbers a value can follow ---------------------------------------------------------------

const NUMBER_TYPES = new Set(['dimension', 'number']);
/** A token's number, in the composition's scheme. */
export function tokenNumber(v: unknown, composition?: string): number | undefined {
  if (typeof v === 'number') return v;
  const t = isToken(v) ? tokenList(composition)?.find((x) => x.ref === v) : undefined;
  return t && typeof t.value === 'number' ? t.value : undefined;
}
/** Whether a value is a size or a number token. */
export const isNumberToken = (v: unknown) => isToken(v) && NUMBER_TYPES.has(tokenList()?.find((x) => x.ref === v)?.type ?? '');
// the design system's sizes a prop is likely to take, by its name: a type size for a font size, a corner for a radius
const FITS: [RegExp, RegExp][] = [
  [/^(fontSize|size)$/, /\.(type|typescale)\./],
  [/radius|corner/i, /\.corner\./],
  [/^(gap|padding|margin|space|spacing|inset)/i, /\.spacing\./],
  [/opacity|alpha/i, /\.state\./],
];
/** The sizes and numbers a prop's value can follow: the project's own first, then the design system's that fit the
 * prop (its type sizes for a font size), each with its value. */
export function numberTokens(key = ''): PickerItem[] {
  const all = (tokenList() ?? []).filter((t) => NUMBER_TYPES.has(t.type));
  const fit = FITS.find(([k]) => k.test(key))?.[1];
  const mine = all.filter((t) => t.own);
  const kit = all.filter((t) => !t.own && (!fit || fit.test(t.ref)));
  return [...mine, ...kit].map((t) => ({
    value: t.ref,
    title: `${tokenTitle(t.ref)} · ${typeof t.value === 'number' ? t.value : String(t.value)}`,
  }));
}

/** A value as the stage draws it: a token's own value in the theme shown (a token just made is not in the stage's
 * tokens yet), anything else as it is. */
export function drawn(v: unknown, composition: string | undefined, dark: boolean): unknown {
  const t = isToken(v) ? tokenList(composition)?.find((x) => x.ref === v) : undefined;
  if (!t) return v;
  const light = t.light ?? t.value;
  return dark ? (t.dark ?? light) : light;
}
