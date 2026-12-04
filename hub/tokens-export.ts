// Design tokens out of the Hub, for any project (docs/motion-spec.md#tokens): a theme preset, or the tokens a bundle
// carries, as CSS variables, as Tailwind v4 theme variables, as DTCG JSON, and as the cssVars of a shadcn item.
//   GET /t/<name>.css            :root { --md-sys-color-primary: … } light, and the dark scheme under .dark,
//                                [data-theme="dark"] and prefers-color-scheme (unless the page says .light)
//   GET /t/<name>.tailwind.css   the same, then @theme inline mapping them to Tailwind's names (bg-primary, rounded-large)
//   GET /t/<name>.json           DTCG as MOGA reads it: { md: { sys: { color: { primary: { $type, $value, $extensions: { dark } } } } } }
// <name> is m3-expressive (the player's default preset, packages/player/dist/theme.js) or a package (moga/motion).
import type { Token } from '../packages/player/player.ts';

export type Flat = Record<string, Token>;

/** A token's CSS variable: md.sys.color.primary -> --md-sys-color-primary. */
export const cssVar = (path: string) => '--' + path.replace(/\./g, '-');

/** A token's value as CSS, or undefined for one CSS has no single value for (a spring, a type style). */
export function cssValue(t: Token, v: unknown): string | undefined {
  if (typeof v === 'number') return t.type === 'dimension' ? `${v}px` : String(v);
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && v.every((x) => typeof x === 'number') && v.length === 4) return `cubic-bezier(${v.join(', ')})`;
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join(', ');
  if (v && typeof v === 'object' && 'value' in v && 'unit' in v) return `${(v as { value: number }).value}${(v as { unit: string }).unit}`;
  return undefined;
}

const block = (sel: string, vars: [string, string][]) => (vars.length ? `${sel} {\n${vars.map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n` : '');

/** The variables of each scheme: what both share, and what each sets (the colours, mostly). */
export function schemes(flat: Flat) {
  const light: [string, string][] = [],
    dark: [string, string][] = [];
  for (const [path, t] of Object.entries(flat).sort(([a], [b]) => a.localeCompare(b))) {
    const l = cssValue(t, t.value);
    if (l === undefined) continue;
    light.push([cssVar(path), l]);
    const d = t.dark === undefined ? undefined : cssValue(t, t.dark);
    if (d !== undefined && d !== l) dark.push([cssVar(path), d]);
  }
  return { light, dark };
}

/** The tokens as CSS variables: light on :root, dark where the page or the system asks for it. */
export function toCss(flat: Flat, title: string, extra = ''): string {
  const { light, dark } = schemes(flat);
  return `/* ${title}: design tokens as CSS variables. Dark: add class="dark" or data-theme="dark" to <html>, or follow the system. */
${block(':root', light)}${block(':root.dark, :root[data-theme="dark"]', dark)}${
    dark.length ? `@media (prefers-color-scheme: dark) {\n${block(':root:not(.light):not([data-theme="light"])', dark).replace(/^/gm, '  ')}}\n` : ''
  }${extra}`;
}

/** Tailwind v4 names for them: a colour as --color-<role>, a corner as --radius-<size>, a typeface as --font-<name>. */
export function tailwindTheme(flat: Flat): [string, string][] {
  const out: [string, string][] = [];
  for (const [path, t] of Object.entries(flat).sort(([a], [b]) => a.localeCompare(b))) {
    if (cssValue(t, t.value) === undefined) continue;
    const last = path.split('.');
    const color = /(^|\.)color\.(.+)$/.exec(path);
    const corner = /\.shape\.corner\.(.+)$/.exec(path);
    const face = /\.typeface\.(.+)$/.exec(path);
    if (t.type === 'color' && color && !path.includes('.ref.')) out.push([`--color-${color[2].replace(/\./g, '-')}`, `var(${cssVar(path)})`]);
    else if (corner) out.push([`--radius-${corner[1].replace(/\./g, '-')}`, `var(${cssVar(path)})`]);
    else if (face) out.push([`--font-${face[1].replace(/\./g, '-')}`, `var(${cssVar(path)})`]);
    else if (t.type === 'fontFamily') out.push([`--font-${last[last.length - 1]}`, `var(${cssVar(path)})`]);
  }
  return out;
}

export const toTailwind = (flat: Flat, title: string, extra = '') =>
  toCss(flat, title, extra) + `\n/* Tailwind v4: bg-primary, text-on-surface, rounded-large, font-brand … */\n${block('@theme inline', tailwindTheme(flat))}`;

/** The tokens as a DTCG tree, a dark value under $extensions.dark (as MOGA writes it). */
export function toDtcg(flat: Flat): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [path, t] of Object.entries(flat).sort(([a], [b]) => a.localeCompare(b))) {
    let at = root;
    const parts = path.split('.');
    for (const p of parts.slice(0, -1)) at = (at[p] ??= {}) as Record<string, unknown>;
    at[parts[parts.length - 1]] = {
      ...(t.type ? { $type: t.type } : {}),
      $value: t.value,
      ...(t.dark !== undefined ? { $extensions: { dark: t.dark } } : {}),
    };
  }
  return root;
}

/** shadcn's cssVars: every variable on :root (light), the dark scheme's under .dark, Tailwind's names under theme. */
export function shadcnCssVars(flat: Flat) {
  const { light, dark } = schemes(flat);
  const strip = (v: [string, string][]) => Object.fromEntries(v.map(([k, x]) => [k.slice(2), x]));
  return { theme: strip(tailwindTheme(flat)), light: strip(light), dark: strip(dark) };
}
