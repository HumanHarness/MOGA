// Every recipe of MOGA's sound-effects library, in category order.
import type { Recipe } from '../recipe.ts';
import { clicks } from './click.ts';
import { dings } from './ding.ts';
import { downers } from './downer.ts';
import { glitches } from './glitch.ts';
import { impacts } from './impact.ts';
import { pops } from './pop.ts';
import { risers } from './riser.ts';
import { swooshes } from './swoosh.ts';
import { ticks } from './tick.ts';
import { transitions } from './transition.ts';
import { typewriters } from './typewriter.ts';
import { whooshes } from './whoosh.ts';

export const RECIPES: Recipe[] = [
  ...whooshes,
  ...swooshes,
  ...pops,
  ...clicks,
  ...ticks,
  ...dings,
  ...risers,
  ...downers,
  ...impacts,
  ...glitches,
  ...typewriters,
  ...transitions,
];
