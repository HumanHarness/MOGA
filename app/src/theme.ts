import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import tokens from '../../tokens/tokens.json';

// The Studio chrome is themed by the same M3 Expressive tokens that drive the motion graphics.
type Tok = { $value: string; $extensions?: { dark?: string } };
const c = tokens.color as Record<string, Tok>;
const pair = (k: string): [string, string] => [c[k].$value, c[k].$extensions?.dark ?? c[k].$value];
const corner = tokens.shape.corner;
const px = (v: number) => `${v}px`;

export const mogaTheme = defineTheme({
  name: 'moga',
  extends: neutralTheme,
  tokens: {
    '--color-accent': pair('primary'),
    '--color-on-accent': pair('onPrimary'),
    '--color-text-accent': pair('primary'),
    '--color-background-body': pair('surface'),
    '--color-background-surface': pair('surfaceContainer'),
    '--color-background-card': pair('surfaceContainer'),
    '--color-text-primary': pair('onSurface'),
    '--color-text-secondary': pair('onSurfaceVariant'),
    // M3 Expressive corners: elements (buttons, inputs) medium, containers large, page extra-large
    '--radius-element': px(corner.medium.$value),
    '--radius-container': px(corner.large.$value),
    '--radius-page': px(corner.extraLarge.$value),
  },
});
