// Concentric corners: a surface inset inside another keeps the same curve, so its radius is the outer radius less the
// inset, never below M3 Expressive's extra-small corner. Read from the theme's own tokens, so a token change carries through.
import theme from '../theme.json';

const px = (token: string) => parseFloat((theme.cssVars.theme as Record<string, string>)[token] ?? '0');

/** The corner radius (px) of a surface inset `pad` (a --space-* token) inside one with corner `outer` (a --radius-* token). */
export const concentric = (outer: `radius${string}`, pad: `space-${string}`) => Math.max(px('radius-xs'), px(outer) - px(pad));

/** A --space-* token in px, for a length computed in style={{ }}. */
export const space = (token: `space-${string}`) => px(token);

/** A --radius-* token in px, for a corner set in style={{ }}. */
export const radius = (token: `radius${string}`) => px(token);

/** An M3 elevation level (theme.json `elevation-0` … `elevation-5`) as a box shadow, for style={{ boxShadow }}: NSH
 * draws a shadow set in style, not one named by a class. */
export const elevation = (level: 0 | 1 | 2 | 3 | 4 | 5) => (theme.cssVars.theme as Record<string, string>)[`elevation-${level}`] ?? 'none';
