// A value's colour in an element's params (its dot, its chip, its keyframes on the play bar): the colour labels' hues,
// drawn from the theme's `param-*` tokens (scripts/studio-theme.ts), which sit level with one another in light and
// dark. The asset library keeps its own `label-*` (labels.ts).
import type { Label } from './labels';

/** A value's colour as it is drawn: its ink (a dot, a diamond) and the words on its container as tones; as classes, its
 * container (a chip), the words on it, and its ink solid. */
export type ParamLook = {
  ink: `param-${Label}`;
  onTone: `on-param-${Label}-container`;
  fill: string;
  hover: string;
  on: string;
  solid: string;
};
export const PARAM_LOOK: Record<Label, ParamLook> = {
  blue: {
    ink: 'param-blue',
    onTone: 'on-param-blue-container',
    fill: 'bg-param-blue-container',
    hover: 'hover:bg-param-blue/10',
    on: 'text-on-param-blue-container',
    solid: 'bg-param-blue',
  },
  purple: {
    ink: 'param-purple',
    onTone: 'on-param-purple-container',
    fill: 'bg-param-purple-container',
    hover: 'hover:bg-param-purple/10',
    on: 'text-on-param-purple-container',
    solid: 'bg-param-purple',
  },
  pink: {
    ink: 'param-pink',
    onTone: 'on-param-pink-container',
    fill: 'bg-param-pink-container',
    hover: 'hover:bg-param-pink/10',
    on: 'text-on-param-pink-container',
    solid: 'bg-param-pink',
  },
  red: {
    ink: 'param-red',
    onTone: 'on-param-red-container',
    fill: 'bg-param-red-container',
    hover: 'hover:bg-param-red/10',
    on: 'text-on-param-red-container',
    solid: 'bg-param-red',
  },
  clay: {
    ink: 'param-clay',
    onTone: 'on-param-clay-container',
    fill: 'bg-param-clay-container',
    hover: 'hover:bg-param-clay/10',
    on: 'text-on-param-clay-container',
    solid: 'bg-param-clay',
  },
  amber: {
    ink: 'param-amber',
    onTone: 'on-param-amber-container',
    fill: 'bg-param-amber-container',
    hover: 'hover:bg-param-amber/10',
    on: 'text-on-param-amber-container',
    solid: 'bg-param-amber',
  },
  green: {
    ink: 'param-green',
    onTone: 'on-param-green-container',
    fill: 'bg-param-green-container',
    hover: 'hover:bg-param-green/10',
    on: 'text-on-param-green-container',
    solid: 'bg-param-green',
  },
  teal: {
    ink: 'param-teal',
    onTone: 'on-param-teal-container',
    fill: 'bg-param-teal-container',
    hover: 'hover:bg-param-teal/10',
    on: 'text-on-param-teal-container',
    solid: 'bg-param-teal',
  },
};
