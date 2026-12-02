import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import m3e from '../../tokens/m3e.json';

// The Studio chrome is themed by the same M3 Expressive tokens that drive the motion graphics (classic-blue scheme).
type Tok = { $value: string; $extensions?: { 'm3e.modes'?: Record<string, string> } };
const c = m3e.md.sys.color as unknown as Record<string, Tok>;
const pair = (k: string): [string, string] => {
  const m = c[k].$extensions?.['m3e.modes'] ?? {};
  return [m['classic-blue/tonal-spot/light'] ?? c[k].$value, m['classic-blue/tonal-spot/dark'] ?? c[k].$value];
};
const corner = m3e.md.sys.shape.corner;

export const mogaTheme = defineTheme({
  name: 'moga',
  extends: neutralTheme,
  tokens: {
    '--color-accent': pair('primary'),
    '--color-on-accent': pair('on-primary'),
    '--color-text-accent': pair('primary'),
    '--color-background-body': pair('surface'),
    '--color-background-surface': pair('surface-container'),
    '--color-background-card': pair('surface-container'),
    '--color-text-primary': pair('on-surface'),
    '--color-text-secondary': pair('on-surface-variant'),
    // M3 Expressive corners: elements (buttons, inputs) medium, containers large, page extra-large
    '--radius-element': corner.medium.$value,
    '--radius-container': corner.large.$value,
    '--radius-page': corner['extra-large'].$value,
  },
});
