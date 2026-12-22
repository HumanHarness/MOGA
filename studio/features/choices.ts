// The project's design tokens and the fonts a text can take, for the tokens tab and the library: each by a name a person
// reads in their language, never as written in the file ({md.sys.color.tertiary-fixed} reads 第三色 固定).
import { signal, untracked, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RpcResults } from '../../core/operation-rpc.ts';
import { base, rpc, server } from '../api';
import { here, scopedComputed } from '../scope';
import { tell } from '../store';
import type { ComboItem } from '../ui/combo';
import { errorWords } from './error-words';
import { latestRead } from './latest-read';

/** A design token as list_tokens gives it: its value in the scheme and theme asked for, light and dark, whether the
 * project sets it and how many places use it. */
export type Token = RpcResults['list_tokens'][number];

/** A word of the Studio's for a key, or the fallback when it has none. */
export const word = (key: string, fallback: string) => {
  const said = tr(key as Parameters<typeof tr>[0]);
  return !said || said.endsWith(key) ? fallback : said;
};

// A window can open another project with the same composition names. Keep each project's pending reads
// and their signals together, so a late reply can only update the list that requested it.
const lists = scopedComputed(() => {
  base();
  return new Map<string, ReturnType<typeof compositionTokens>>();
});

function compositionTokens(composition: string, forget: () => void) {
  const w = here();
  const tokens = signal<Token[] | null>(null);
  const order = latestRead();
  const reload = () =>
    order.read((newest) =>
      rpc('list_tokens', composition ? { composition } : {}, w).then(
        (all) => {
          if (newest()) tokens.set(all);
        },
        () => {
          if (newest() && !untracked(tokens)) forget();
        },
      ),
    );
  return { tokens, reload };
}

/** The project's design tokens in a composition's colour scheme and theme, asked for once per composition. */
export function tokenList(composition = '') {
  const cache = lists();
  let entry = cache.get(composition);
  if (!entry) {
    entry = compositionTokens(composition, () => cache.delete(composition));
    cache.set(composition, entry);
    void entry.reload();
  }
  return entry.tokens();
}

/** The tokens changed in this window's project: read each cached composition again. Resolves once the lists show them. */
export function reloadTokens(): Promise<unknown> {
  return Promise.all([...lists().values()].map((entry) => entry.reload()));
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
  const t = lists()
    .get('')
    ?.tokens()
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
// --- fonts: the bundled four, the project's own, then the ones installed on this machine -----------------------------

const BUNDLED = ['sans', 'serif', 'mono', 'flex'];
type Fonts = { project: string[]; system: string[] };
const fontsByServer = new Map<string, Signal<Fonts>>();
function fontsHere(): Signal<Fonts> {
  const host = server();
  let fonts = fontsByServer.get(host);
  if (!fonts) {
    fonts = signal<Fonts>({ project: [], system: [] });
    fontsByServer.set(host, fonts);
    const got = fonts;
    void rpc('list_fonts', {}).then(
      (r) => got.set({ project: r.project ?? [], system: r.system }),
      () => fontsByServer.delete(host),
    );
  }
  return fonts;
}

/** A font picked for a text: one installed on this machine is copied into the project first (add_font), since a text
 * draws only with fonts the project carries (docs/decisions/web.md section 8). False, with the reason told, when it
 * cannot be (its licence forbids embedding it); the pick is then not made. */
export async function pickFont(value: string): Promise<boolean> {
  const fonts = fontsHere();
  const { project, system } = untracked(fonts);
  if (BUNDLED.includes(value) || project.includes(value) || !system.includes(value)) return true;
  try {
    const r = await rpc('add_font', { family: value });
    fonts.set({ project: [...untracked(fonts).project, r.family], system });
    return true;
  } catch (e) {
    tell(errorWords(e));
    return false;
  }
}

/** The fonts a text can take: the four the Studio brings (by name), the project's own, then this machine's (with where
 * they come from; picking one adds it to the project, pickFont). */
export function fontItems(current: string): ComboItem[] {
  const fonts = fontsHere();
  const bundled = word('review.font_bundled', 'MOGA');
  const system = word('review.font_system', 'System');
  const project = word('tokens.project', 'Project');
  const own = (tokenList() ?? []).filter((t) => t.type === 'fontFamily');
  const items = [
    ...own.map((t) => ({ value: t.ref, title: t.ref.slice(1, -1), detail: project, font: String(t.value) })),
    ...BUNDLED.map((f) => ({ value: f, title: word(`call.choice.${f}`, f), detail: bundled })),
    ...fonts().project.map((f) => ({ value: f, title: f, detail: project, font: f })),
    ...fonts()
      .system.filter((f) => !fonts().project.includes(f))
      .map((f) => ({ value: f, title: f, detail: system, font: f })),
  ];
  return items.some((i) => i.value === current) ? items : [{ value: current, title: current, detail: system }, ...items];
}
