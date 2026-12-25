// The colour labels as dots the desktop's menus show: bitmaps, since the system draws those menus and paints an SVG in
// its own text colour. scripts/studio-theme.ts writes the files from the theme's `label-*` colours.
import { colorScheme, type ImageAsset } from 'nsh';
import type { Label } from './labels';
import blueLight from '../art/labels/blue-light.png';
import blueLightChecked from '../art/labels/blue-light-checked.png';
import blueDark from '../art/labels/blue-dark.png';
import blueDarkChecked from '../art/labels/blue-dark-checked.png';
import purpleLight from '../art/labels/purple-light.png';
import purpleLightChecked from '../art/labels/purple-light-checked.png';
import purpleDark from '../art/labels/purple-dark.png';
import purpleDarkChecked from '../art/labels/purple-dark-checked.png';
import pinkLight from '../art/labels/pink-light.png';
import pinkLightChecked from '../art/labels/pink-light-checked.png';
import pinkDark from '../art/labels/pink-dark.png';
import pinkDarkChecked from '../art/labels/pink-dark-checked.png';
import redLight from '../art/labels/red-light.png';
import redLightChecked from '../art/labels/red-light-checked.png';
import redDark from '../art/labels/red-dark.png';
import redDarkChecked from '../art/labels/red-dark-checked.png';
import clayLight from '../art/labels/clay-light.png';
import clayLightChecked from '../art/labels/clay-light-checked.png';
import clayDark from '../art/labels/clay-dark.png';
import clayDarkChecked from '../art/labels/clay-dark-checked.png';
import amberLight from '../art/labels/amber-light.png';
import amberLightChecked from '../art/labels/amber-light-checked.png';
import amberDark from '../art/labels/amber-dark.png';
import amberDarkChecked from '../art/labels/amber-dark-checked.png';
import greenLight from '../art/labels/green-light.png';
import greenLightChecked from '../art/labels/green-light-checked.png';
import greenDark from '../art/labels/green-dark.png';
import greenDarkChecked from '../art/labels/green-dark-checked.png';
import tealLight from '../art/labels/teal-light.png';
import tealLightChecked from '../art/labels/teal-light-checked.png';
import tealDark from '../art/labels/teal-dark.png';
import tealDarkChecked from '../art/labels/teal-dark-checked.png';

/** A label's dot in light and dark, each plain and with a check in it. */
const DOTS: Record<Label, Record<'light' | 'dark', readonly [plain: ImageAsset, checked: ImageAsset]>> = {
  blue: { light: [blueLight, blueLightChecked], dark: [blueDark, blueDarkChecked] },
  purple: { light: [purpleLight, purpleLightChecked], dark: [purpleDark, purpleDarkChecked] },
  pink: { light: [pinkLight, pinkLightChecked], dark: [pinkDark, pinkDarkChecked] },
  red: { light: [redLight, redLightChecked], dark: [redDark, redDarkChecked] },
  clay: { light: [clayLight, clayLightChecked], dark: [clayDark, clayDarkChecked] },
  amber: { light: [amberLight, amberLightChecked], dark: [amberDark, amberDarkChecked] },
  green: { light: [greenLight, greenLightChecked], dark: [greenDark, greenDarkChecked] },
  teal: { light: [tealLight, tealLightChecked], dark: [tealDark, tealDarkChecked] },
};
/** `label`'s dot as the window's theme shows it, with a check in it while `checked`. */
export const labelDot = (label: Label, checked?: boolean): ImageAsset => DOTS[label][colorScheme() === 'dark' ? 'dark' : 'light'][checked ? 1 : 0];
