// Writes the desktop app's theme (studio/theme.json, NSH's shadcn-style cssVars) from the M3 Expressive tokens, so the app's
// chrome and the videos share one source: the classic-blue tonal-spot scheme, M3 Expressive corners. Run after
// tokens/m3e.json changes; `pnpm lint` fails when the file is stale.
// Also the colour labels as dots for the desktop's menus (studio/art/labels, scripts/label-dots.ts).
//   node scripts/studio-theme.ts [--check]
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { dotRows, holds, png } from './label-dots.ts';

// M3's own colour code: its published modules leave `.js` off a few relative imports, which Node's loader needs
registerHooks({
  resolve: (spec, ctx, next) => {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.') && ctx.parentURL?.includes('material-color-utilities')) return next(`${spec}.js`, ctx);
      throw e;
    }
  },
});
const { argbFromHex, hexFromArgb, Hct, SchemeTonalSpot, TonalPalette } = await import('@material/material-color-utilities');

import { ANNOTATION, LABELS, LABEL_SOURCE } from '../core/labels.ts';

const REPO = path.resolve(import.meta.dirname, '..');
type Tok = { $value: string; $extensions?: { 'm3e.modes'?: Record<string, string> } };
const m3e = JSON.parse(fs.readFileSync(path.join(REPO, 'tokens/m3e.json'), 'utf8'));
const color = m3e.md.sys.color as Record<string, Tok>;
const corner = m3e.md.sys.shape.corner as Record<string, Tok>;
const spacing = m3e.md.sys.spacing as Record<string, Tok>;
const elevation = m3e.md.sys.elevation as Record<string, Tok>;
const typescale = m3e.md.sys.typescale as Record<string, { $value: { fontSize: string; lineHeight: string; letterSpacing: string } }>;
// the M3 type roles the Studio uses: sizes, line heights and letter spacing as variables, read by classes like
// text-(length:--type-body-small) leading-(--type-body-small-line) tracking-(--type-body-small-tracking)
// (scripts/design-lint.ts allows only these)
export const TYPE_ROLES = [
  'label-small',
  'label-medium',
  'label-large',
  'body-small',
  'body-medium',
  'body-large',
  'title-small',
  'title-medium',
  'title-large',
];
const pick = (role: string, mode: 'light' | 'dark', seed = 'classic-blue', variant = 'tonal-spot') =>
  color[role].$extensions?.['m3e.modes']?.[`${seed}/${variant}/${mode}`] ?? color[role].$value;
// the schemes a person can pick in Settings: M3 Expressive's seed colours, each in the M3 variants that keep to the seed's own
// hue (expressive turns its secondary to another hue, so it is left out: one colour, told apart by how light it is)
export const SEEDS = ['classic-blue', 'mist-purple', 'forest-green', 'warm-amber'];
export const VARIANTS = ['tonal-spot', 'vibrant', 'fidelity'];

// shadcn's names (what NSH's classes and nsh/base use) → M3 roles
const ROLES: Record<string, string> = {
  background: 'surface',
  foreground: 'on-surface',
  card: 'surface-container-low',
  'card-foreground': 'on-surface',
  popover: 'surface-container-high',
  'popover-foreground': 'on-surface',
  primary: 'primary',
  'primary-foreground': 'on-primary',
  secondary: 'secondary-container',
  'secondary-foreground': 'on-secondary-container',
  muted: 'surface-container-highest',
  'muted-foreground': 'on-surface-variant',
  accent: 'surface-container-high',
  'accent-foreground': 'on-surface',
  destructive: 'error',
  'destructive-foreground': 'on-error',
  border: 'outline-variant',
  input: 'outline',
  ring: 'primary',
  sidebar: 'surface-container',
  'sidebar-foreground': 'on-surface',
  // M3 roles by their own names, for what shadcn has no word for
  'surface-container-lowest': 'surface-container-lowest',
  'surface-container-low': 'surface-container-low',
  'surface-container': 'surface-container',
  'surface-container-high': 'surface-container-high',
  'surface-container-highest': 'surface-container-highest',
  'primary-container': 'primary-container',
  'on-primary-container': 'on-primary-container',
  'secondary-container': 'secondary-container',
  'on-secondary-container': 'on-secondary-container',
  // the Studio's accent (a notice, the guide's pointer) stays in the seed's hue: M3's tertiary is another hue, so the
  // accent roles take the secondary family's muted tones, set apart by lightness only
  tertiary: 'secondary',
  'on-tertiary': 'on-secondary',
  'tertiary-container': 'secondary-container',
  'on-tertiary-container': 'on-secondary-container',
  // a bad example: the error container
  bad: 'error-container',
  'bad-foreground': 'on-error-container',
  outline: 'outline',
  'inverse-surface': 'inverse-surface',
  'inverse-on-surface': 'inverse-on-surface',
  scrim: 'scrim',
};
// a good example: M3 Expressive's forest-green scheme, so good and bad never read as the same colour
const GOOD = { good: 'primary-container', 'good-foreground': 'on-primary-container', 'good-strong': 'primary' };

// where the colour goes: the theme colour is a highlight on the 10-20 % of the screen that has a colour of its own (a
// button, a selection, the playhead); the variant (how strong) reaches only those (primary, its ink and the focus ring); everything large (the window, panels, cards, fields, lines, the muted fills) keeps
// the seed's calm tonal-spot neutrals whatever the variant, so a vivid variant never floods the screen
const CALM = new Set([
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'border',
  'input',
  'sidebar',
  'sidebar-foreground',
  'surface-container-lowest',
  'surface-container-low',
  'surface-container',
  'surface-container-high',
  'surface-container-highest',
  'outline',
  'inverse-surface',
  'inverse-on-surface',
  'scrim',
  'primary-container',
  'on-primary-container',
  'secondary',
  'secondary-foreground',
  'secondary-container',
  'on-secondary-container',
  'tertiary',
  'on-tertiary',
  'tertiary-container',
  'on-tertiary-container',
]);
// colour labels (core/labels.ts): each label's ink (icons), container (bars, tiles) and the words on its container,
// the same whatever scheme the Studio is in. In the dark, a tertiary's tonal-spot container is light, so the
// containers there take the fixed-variant tone that primary's dark container has.
const labelVars = (mode: 'light' | 'dark') =>
  Object.fromEntries(
    LABELS.flatMap((l) => {
      const { seed, role, ink } = LABEL_SOURCE[l];
      const fixed = mode === 'dark' && role !== 'error';
      return [
        [`label-${l}`, pick(role, mode, ink?.seed ?? seed, ink?.variant ?? 'vibrant')],
        [`label-${l}-container`, pick(fixed ? `on-${role}-fixed-variant` : `${role}-container`, mode, seed)],
        [`on-label-${l}-container`, pick(fixed ? `${role}-fixed` : `on-${role}-container`, mode, seed)],
      ];
    }),
  );
// a value's own colour in an element's params (the dot, the chip, its keyframes on the play bar): the same labels'
// seeds and roles, but every one from its seed's tonal-spot palette at one set of tones, so the eight sit level with
// each other (none louder, light or dark). Red's error palette is far more saturated, so it keeps its hue at the
// others' chroma. The asset library's label-* stay as they are.
const PARAM_TONES = { light: { ink: 45, container: 92, on: 25 }, dark: { ink: 78, container: 28, on: 88 } };
const PARAM_CHROMA = 32;
const paramPalette = (l: (typeof LABELS)[number]) => {
  const { seed, role } = LABEL_SOURCE[l];
  // (its typings leave `.js` off too, so the scheme's palettes are named here)
  type Palette = ReturnType<typeof TonalPalette.fromHueAndChroma>;
  const s = new SchemeTonalSpot(Hct.fromInt(argbFromHex(m3e.md.ref.seed[seed].$value)), false, 0, '2025', 'phone') as unknown as Record<
    `${typeof role}Palette`,
    Palette
  >;
  const p = s[`${role}Palette`];
  return role === 'error' ? TonalPalette.fromHueAndChroma(p.hue, PARAM_CHROMA) : p;
};
const PARAM_PALETTES = Object.fromEntries(LABELS.map((l) => [l, paramPalette(l)]));
const paramVars = (mode: 'light' | 'dark') =>
  Object.fromEntries(
    LABELS.flatMap((l) => {
      const p = PARAM_PALETTES[l]!;
      const t = PARAM_TONES[mode];
      return [
        [`param-${l}`, hexFromArgb(p.tone(t.ink))],
        [`param-${l}-container`, hexFromArgb(p.tone(t.container))],
        [`on-param-${l}-container`, hexFromArgb(p.tone(t.on))],
      ];
    }),
  );
const vars = (mode: 'light' | 'dark', seed = 'classic-blue', variant = 'tonal-spot') => ({
  ...labelVars(mode),
  ...paramVars(mode),
  ...Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, pick(r, mode, seed, CALM.has(k) ? 'tonal-spot' : variant)])),
  // good stays the calm green whatever the scheme and variant
  ...Object.fromEntries(Object.entries(GOOD).map(([k, r]) => [k, pick(r, mode, 'forest-green')])),
  // a part circled on a frame or a picture: one bright red in both themes and every scheme, since it is drawn on
  // footage, not on the window, and must stand out on whatever the footage shows
  annotation: ANNOTATION,
});
const schemes = {
  $comment: 'Generated by scripts/studio-theme.ts from tokens/m3e.json. Do not edit.',
  schemes: Object.fromEntries(SEEDS.flatMap((seed) => VARIANTS.map((v) => [`${seed}/${v}`, { light: vars('light', seed, v), dark: vars('dark', seed, v) }]))),
};
const theme = {
  $comment: 'Generated by scripts/studio-theme.ts from tokens/m3e.json. Do not edit.',
  cssVars: {
    theme: {
      // M3 Expressive corners: inner corners (a split button's join, a slider track at its handle) extra-small,
      // controls medium, panels large, sheets extra-large
      'radius-xs': corner['extra-small'].$value,
      'radius-sm': corner.small.$value,
      radius: corner.medium.$value,
      'radius-lg': corner.large.$value,
      // large-increased (20px): half a 40px control, the outer corners of a split button at its full size
      'radius-lg-increased': corner['large-increased'].$value,
      'radius-xl': corner['extra-large'].$value,
      'radius-full': '9999px',
      // M3 spacing: space-1 is 2px, space-3 8px, space-5 16px, ... (p-(--space-3), gap-(--space-2))
      ...Object.fromEntries(Object.entries(spacing).map(([k, v]) => [`space-${k}`, v.$value])),
      // panels: one gap between every panel and around them; one header height for every panel
      'panel-gap': spacing['3'].$value,
      'panel-header': spacing['10'].$value,
      // M3 elevation: elevation-0 (none) to elevation-5, as box shadows (shadow-(--elevation-3)): a floating surface at
      // rest, and raised while it can be or is being dragged
      ...Object.fromEntries(Object.entries(elevation).map(([k, v]) => [k.replace('level', 'elevation-'), v.$value])),
      // the Control Rail: one column of switches, each an icon over a short label (M3 navigation rail)
      'rail-width': '72px',
      ...Object.fromEntries(
        TYPE_ROLES.flatMap((r) => [
          [`type-${r}`, typescale[r].$value.fontSize],
          [`type-${r}-line`, typescale[r].$value.lineHeight],
          [`type-${r}-tracking`, typescale[r].$value.letterSpacing],
        ]),
      ),
    },
    light: vars('light'),
    dark: vars('dark'),
  },
};
const check = process.argv.includes('--check');
/** Writes `name`, or with --check says it is stale and stops. */
function put(name: string, body: string | Buffer, same: (had: Buffer) => boolean) {
  const out = path.join(REPO, name);
  if (!check) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, body);
    console.log('wrote ' + name);
  } else if (!fs.existsSync(out) || !same(fs.readFileSync(out))) {
    console.error(`${name} is stale: run node scripts/studio-theme.ts`);
    process.exit(1);
  }
}
for (const [name, body] of [
  ['studio/theme.json', theme],
  ['studio/themes.json', schemes],
] as const) {
  const text = JSON.stringify(body, null, 2) + '\n';
  put(name, text, (had) => had.toString() === text);
}
// the labels as dots for the desktop's menus (scripts/label-dots.ts)
for (const mode of ['light', 'dark'] as const) {
  const colours = theme.cssVars[mode] as Record<string, string>;
  for (const l of LABELS)
    for (const checked of [false, true]) {
      const rows = dotRows(colours[`label-${l}`]!, checked ? colours.background : undefined);
      put(`studio/art/labels/${l}-${mode}${checked ? '-checked' : ''}.png`, png(rows), (had) => holds(had, rows));
    }
}
