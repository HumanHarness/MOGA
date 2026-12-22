// Writes ../shape-reveal.tsx from the stage's component (examples/transitions/components/shape-reveal): each shape's
// outline is its radiusAt sampled at 144 angles, as the stage's shapePath does, so edit the shapes there and run this
// again (node engine/library/transitions/generate/shape-reveal.ts).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
// the stage component extends HTMLElement, which Node lacks; a stand-in lets it load for its pure radiusAt
(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const { radiusAt } = await import('../../../../examples/transitions/components/shape-reveal/component.ts');

type Shape = 'circle' | 'cookie' | 'clover' | 'burst' | 'flower';
const SHAPES: Shape[] = ['cookie', 'clover', 'burst', 'flower'];

/** A shape's outline at radius 100, centred on 0, 0: the stage's shapePath at k = 0. */
const outline = (shape: Shape) => {
  let d = '';
  for (let i = 0; i < 144; i++) {
    const a = (i / 144) * Math.PI * 2;
    const r = 100 * radiusAt(shape, a);
    d += `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
  }
  return d + 'Z';
};
const CIRCLE = outline('circle');

const ROLES: Record<string, [string, string]> = {
  primary: ['primary', 'primary-container'],
  tertiary: ['tertiary', 'tertiary-container'],
  secondary: ['secondary', 'secondary-container'],
  inverse: ['inverse-surface', 'primary'],
  surface: ['surface-container-highest', 'surface-container'],
};
const colour = (k: 0 | 1) =>
  ['tertiary', 'secondary', 'inverse', 'surface'].map((n) => `palette === '${n}' ? '{md.sys.color.${ROLES[n]![k]}}'`).join(' : ') +
  ` : '{md.sys.color.${ROLES.primary![k]}}'`;

/** The clock and layer i's pose, as the stage's phase and pose: `g` its growth 0 → 1, `turn` in degrees. */
const pose = (i: 0 | 1) => `const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0
            ? ease('inOutQuart', clamp((cover - ${i === 1 ? 0 : 0.22}) / 0.78, 0, 1), 1)
            : ease('inOutQuart', clamp((reveal - ${i === 0 ? 0 : 0.22}) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * ${i ? -1 : 1} : -spin * g * ${i ? -1 : 1};
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;`;
const fn = (i: 0 | 1, ret: string) => `{(t) => {
          ${pose(i)}
          return ${ret};
        }}`;

const ALL: Shape[] = [...SHAPES, 'circle'];
/** Draws only when `param` names shape `s` (a name it does not know draws the circle, as the stage's radiusAt). A
 * path combiner draws every path it holds, so the choice is made on the combiner, not on the <Morph> inside it. */
const named = (param: string, s: Shape) => (s === 'circle' ? `!(${SHAPES.map((x) => `${param} === '${x}'`).join(' || ')})` : `${param} === '${s}'`);

/** Shape `s` morphing toward a circle by `k`. */
const morph = (id: string, s: Shape, i: 0 | 1, k: string) => `<Morph id="${id}" progress=${fn(i, k)}>
              <Path id="${id}-shape" d="${outline(s)}" />
              <Path id="${id}-round" d="${CIRCLE}" />
            </Morph>`;

const layer = (i: 0 | 1) => `      <Group
        id="cover-${i}"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        opacity=${fn(i, 'reveal <= 0 && g > 0 ? 1 : 0')}
        scale=${fn(i, 'far * g / 100')}
        rotate=${fn(i, 'turn')}
        motionBlur={180}
      >
${ALL.map(
  (s) => `        <Union id="cover-${i}-${s}" when={${named('shape', s)}} fill={${colour(i)}}>
            ${morph(`cover-${i}-${s}-morph`, s, i, 'g * g')}
        </Union>`,
).join('\n')}
      </Group>
${ALL.map(
  (s) => `      <Subtract id="hole-${i}-${s}" when={${named('hole', s)}} fill={${colour(i)}} opacity=${fn(i, 'reveal > 0 && g < 1 ? 1 : 0')}>
        <Rect id="hole-${i}-${s}-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
        <Group
          id="hole-${i}-${s}-at"
          x={clamp(fromX, 0, 1) * 1920}
          y={clamp(fromY, 0, 1) * 1080}
          scale=${fn(i, 'far * g / 100')}
          rotate=${fn(i, 'turn')}
        >
            ${morph(`hole-${i}-${s}-morph`, s, i, 'g')}
        </Group>
      </Subtract>`,
).join('\n')}`;

const src = `// <shape-reveal> (examples/transitions/components/shape-reveal), written by generate/shape-reveal.ts: an M3 Expressive
// shape (a cookie, a clover, a burst, a flower) grows from a point and turns as it swells until it fills the frame; the
// cut happens under it, then a hole opens in it from the same point, in another shape, morphing toward a circle as it
// grows, and the new shot shows through. With shape and hole both \`circle\` it is an iris in and out. Place it over
// the whole frame, on top, centred on the cut (about 1.2 s, the cut at its middle).
//
// Each outline is the stage's radiusAt sampled at 144 angles at radius 100, scaled to the stage's radius and turned
// by its turn; a <Morph> takes it toward the circle as the stage blends it. Two layers, the second colour under the
// main one, each the stage's 78 % of a phase: the under one leads on the way in and trails on the way out. The hole is
// a padded frame <Subtract>ing the shape. Motion blur is the engine's 180° shutter on the growing cover (the stage
// blurs each edge by how far it moved). \`fromX\`, \`fromY\` are the stage's \`x\`, \`y\` (renamed in
// engine/convert-core.ts); \`spin\` is in degrees. \`progress\` below 0 runs on the element's clock; keyed 0 → 1 it
// covers and 1 → 2 it uncovers.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};
export const params = {
  shape: { type: 'string', default: 'cookie', group: 'Look' },
  hole: { type: 'string', default: 'flower', group: 'Look' },
  fromX: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  fromY: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  spin: { type: 'number', default: 90, group: 'Look' },
  palette: { type: 'string', default: 'tertiary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="frame" x={-960} y={-540}>
${layer(1)}
${layer(0)}
  </Group>
);
`;
fs.writeFileSync(path.join(import.meta.dirname, '../shape-reveal.tsx'), src);
// laid out as every file of the repository is
execFileSync('npx', ['oxfmt', path.join(import.meta.dirname, '../shape-reveal.tsx')], { stdio: 'inherit' });
