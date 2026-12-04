// The project's design tokens and the fonts a text can take, for the tokens tab and the library: each by a name a person
// reads in their language, never as written in the file ({md.sys.color.tertiary-fixed} reads 第三色 固定).
import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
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

/** A word of the Studio's for a key, or the fallback when it has none. */
export const word = (key: string, fallback: string) => {
  const said = tr(key as Parameters<typeof tr>[0]);
  return !said || said.endsWith(key) ? fallback : said;
};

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

/** A colour role in words: its own when the Studio has one, else made of its parts (tertiary-fixed-dim → 第三色 固定 暗). */
export function colorTitle(role: string) {
  const own = word(`call.color.${role}`, '');
  if (own) return own;
  const parts = role.split('-');
  const on = parts.includes('on');
  const words = parts.filter((p) => p !== 'on').map((p) => word(`call.color.${p}`, '') || word(`call.color_part.${p}`, p));
  return on ? `${words.join(' ')} · ${word('call.color_part.on', 'on')}` : words.join(' ');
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
const isToken = (v: unknown): v is string => typeof v === 'string' && /^\{[^{}]+\}$/.test(v);
// --- colours ------------------------------------------------------------------------------------------------------

const CSS_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|hsb\(|oklch\(|oklab\(|lab\(|lch\()/i;
/** The colour a value is now: a token's (in the composition's scheme and theme), else itself. */
export function colorOf(v: string, composition?: string) {
  // a token not known yet (the tokens are still coming), or no colour a picker reads (none, currentColor): no fill
  const t = isToken(v) ? tokenList(composition)?.find((x) => x.ref === v) : undefined;
  const c = isToken(v) ? (t ? t.value : '') : v;
  return typeof c === 'string' && (CSS_COLOR.test(c.trim()) || (/^[a-z]+$/i.test(c) && !/^(none|currentcolor|inherit|initial|unset)$/i.test(c)))
    ? c
    : 'transparent';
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
