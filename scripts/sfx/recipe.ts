// What a sound in MOGA's sound-effects library is: a seeded recipe with its name, words in English and Chinese, and a
// render that makes the same stereo samples at any sample rate. `sfx` builds one from a category, a character and a
// number, and finishes every render with `master` (DC removed, clean fades, peak at −1 dBFS).
import { type MasterOpts, type Rand, type Stereo, master, rng } from './synth.ts';

export const CATEGORIES = {
  whoosh: 10,
  swoosh: 6,
  pop: 6,
  click: 8,
  tick: 4,
  ding: 6,
  riser: 6,
  downer: 4,
  impact: 8,
  glitch: 8,
  typewriter: 4,
  transition: 10,
} as const;
export type Category = keyof typeof CATEGORIES;

export type Words = { en: string; zh: string };

export type Recipe = {
  /** The item's path: `sfx/<category>/<category>-<character>-<nn>.ogg`. */
  name: string;
  category: Category;
  title: Words;
  description: Words;
  tags: string[];
  seed: number;
  render: (sr: number) => Float32Array[];
};

export const NAME = /^sfx\/([a-z]+)\/\1(?:-[a-z0-9]+)+-\d{2}\.ogg$/;

/** A recipe: `make(sr, rand)` returns the raw stereo layers' mix; `finish` tunes the master (fades, trim). */
export function sfx(
  category: Category,
  character: string,
  nn: number,
  seed: number,
  title: [string, string],
  description: [string, string],
  tags: string[],
  make: (sr: number, rand: Rand) => Stereo,
  finish: MasterOpts = {},
): Recipe {
  return {
    name: `sfx/${category}/${category}-${character}-${String(nn).padStart(2, '0')}.ogg`,
    category,
    title: { en: title[0], zh: title[1] },
    description: { en: description[0], zh: description[1] },
    tags: [category, ...tags],
    seed,
    render: (sr) => master(make(sr, rng(seed)), sr, finish),
  };
}
