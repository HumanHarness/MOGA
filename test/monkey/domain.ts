// The values the monkey sets each prop of an element to (test/monkey/catalogue.ts): a finite domain per prop, the
// operation that makes its values when they depend on the project, or why it has none yet.
import type { PropType } from '../../core/props.ts';

// ------------------------------------------------------------------ property values
/** A prop's values for the monkey, the operation that makes them (when they depend on the project), or why it has none
 * yet. Every prop of every kind in KINDS must be listed here (test/monkey.test.ts): a new prop without an entry fails
 * the catalogue test. */
export type Domain = readonly unknown[] | { by: string } | { later: string };
// A colour or size may name a token: a kit one, one the project sets (TOKENS), or one it has not made yet.
const colors = ['#ffc600', '#8000ff', '#223344', '{md.sys.color.primary}', '{brand.a}', '{brand.b}'];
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
  clipX: [0, 0.2],
  clipY: [0, 0.3],
  clipW: [1, 0.5],
  clipH: [1, 0.6],
  clipR: [0, 4],
  // shape
  fill: colors,
  stroke: ['#000000', '#ff0000'],
  strokeWidth: [0, 2],
  radius: [0, 6],
  shadow: [null, '0 2px 6px rgba(0,0,0,0.4)'],
  d: { later: 'a path needs its own generator (valid SVG within the box)' },
  kind: { later: 'polygon and star kinds need sides and inner together' },
  sides: { later: 'with kind' },
  inner: { later: 'with kind' },
  draw: [1, 0.5],
  drawStart: [0, 0.25],
  points: { later: 'depth lines need a lens camera fixture' },
  // text
  text: ['A', 'Hi', 'MOGA'],
  font: ['sans', 'serif', 'mono', '{font.display}'],
  fontSize: [10, 16, 24, '{size.title}'],
  fontWeight: [400, 700],
  color: ['#000000', '#ffffff', '{md.sys.color.on-surface}', '{brand.a}'],
  align: ['left', 'center', 'right'],
  wrap: { later: 'wrapping needs a box narrower than the text' },
  letterSpacing: [0, 2],
  typed: [1, 0.5],
  caret: [false, true],
  hold: { later: 'text hold and composition hold share the name; text hold needs typed' },
  split: { later: 'split text units need char: props' },
  stagger: { later: 'with split' },
  staggerFrom: { later: 'with split' },
  staggerEase: { later: 'with split' },
  staggerSeed: { later: 'with split' },
  // a nested composition
  composition: { by: 'switch' },
  in: [0, 0.5, 1],
  start: [0, 0.25, 0.5],
  rate: [1, 0.5, 2],
  loop: [false, true],
  fit: ['cover', 'contain'],
  crop: { later: 'crop rectangles need their own generator' },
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
// `hold` is a text prop (later) and a nested composition's (a boolean): the composition's is generated here.
export const valuesFor = (kind: PropType, prop: string) => (kind === 'composition' && prop === 'hold' ? [false, true] : values(prop));
