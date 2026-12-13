// The values the monkey sets each prop of an element to (test/monkey/catalogue.ts): a finite domain per prop, the
// operation that makes its values when they depend on the project, or why it has none yet.
import type { PropType } from '../../core/props.ts';

// ------------------------------------------------------------------ property values
/** A prop's values for the monkey, the operation that makes them (when they depend on the project), or why it has none
 * yet. Every prop of every kind in KINDS must be listed here (test/monkey.test.ts): a new prop without an entry fails
 * the catalogue test. */
export type Domain = readonly unknown[] | { by: string } | { later: string };
// A colour or size may name a token: a kit one, one the project sets (TOKENS), or one it has not made yet.
const colors = ['#ffc600', '#8000ff', '#223344', '{md.sys.color.primary}', '{brand.a}', '{brand.b}', '{site.brand.ink}'];
export const DOMAIN: Record<string, Domain> = {
  x: [10, 32, 48, 70],
  y: [12, 32, 50],
  anchorX: [0, 5, 10],
  anchorY: [0, 4, 8],
  w: [12, 20, 40],
  h: [8, 12, 24],
  scale: [0.5, 1, 1.5],
  rotate: [0, 30, 90],
  tiltX: [0, 25],
  tiltY: [0, 40],
  opacity: [0, 0.4, 1],
  z: [0, 20, -10],
  front: [0, 1],
  blur: [0, 2],
  // world px: a box about the fixture's elements (test/monkey/more-ops.ts clip sets all five together)
  clipX: [40, 56],
  clipY: [28, 40],
  clipW: [10, 30],
  clipH: [8, 20],
  clipR: [0, 4],
  // shape
  fill: colors,
  stroke: ['#000000', '#ff0000'],
  strokeWidth: [0, 2],
  radius: [0, 6],
  shadow: [null, '0 2px 6px rgba(0,0,0,0.4)'],
  d: { by: 'path' },
  kind: { by: 'kind' },
  sides: { by: 'kind' },
  inner: { by: 'kind' },
  draw: [1, 0.5],
  drawStart: [0, 0.25],
  points: { by: 'points' },
  // text
  text: ['A', 'Hi', 'MOGA'],
  font: ['sans', 'serif', 'mono', '{font.display}'],
  fontSize: [10, 16, 24, '{size.title}'],
  fontWeight: [400, 700],
  color: ['#000000', '#ffffff', '{md.sys.color.on-surface}', '{brand.a}'],
  align: ['left', 'center', 'right'],
  wrap: { by: 'wrap' },
  letterSpacing: [0, 2],
  typed: [1, 0.5],
  caret: [false, true],
  hold: [false, true],
  split: { by: 'split' },
  stagger: { by: 'split' },
  staggerFrom: { by: 'split' },
  staggerEase: { by: 'split' },
  staggerSeed: { by: 'split' },
  // a nested composition
  composition: { by: 'switch' },
  in: [0, 0.5, 1],
  start: [0, 0.25, 0.5],
  rate: [1, 0.5, 2],
  loop: [false, true],
  fit: ['cover', 'contain'],
  crop: { by: 'crop' },
  // a video (in, start, rate and fit above)
  src: { by: 'source' },
  volume: [1, 0.5],
  muted: [false, true],
  fadeIn: [0, 0.5],
  fadeOut: [0, 0.5],
  // an adjustment (opacity above)
  exposure: [0, 1, -1],
  contrast: [0, 0.5, -0.4],
  saturation: [1, 0, 1.8],
  temperature: [0, 0.7, -0.7],
  tint: [0, 0.6],
  curve: [
    [
      [0, 0],
      [1, 1],
    ],
    [
      [0, 0.2],
      [1, 0.8],
    ],
    [
      [0, 0],
      [0.5, 0.8],
      [1, 1],
    ],
  ],
  lut: { by: 'look' },
  lutMix: [1, 0.5, 0],
  // a code element (start and radius above)
  html: { by: 'page' },
  drive: ['auto', 'seek'],
  seed: [1, 2],
  params: { by: 'param' },
  // a kept site's piece (src above, by source)
  build: [0, 0.5],
  buildGap: [0.12, 0.3],
  // a component
  tag: { by: 'tag' },
  attrs: { by: 'attr' },
};
export const values = (prop: string): readonly unknown[] | undefined => (Array.isArray(DOMAIN[prop]) ? (DOMAIN[prop] as readonly unknown[]) : undefined);
// `hold` is a text's (with typed: the untyped rest keeps its space) and a nested composition's (its last frame stays).
export const valuesFor = (_kind: PropType, prop: string) => values(prop);
/** The element kinds the monkey acts on so far. Every prop of each must be in DOMAIN. */
export const KINDS: readonly PropType[] = ['shape', 'text', 'composition', 'video', 'image', 'adjustment', 'group', 'code', 'html', 'component'];
