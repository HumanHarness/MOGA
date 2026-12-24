// Writes ../shape-beat.tsx and ../expressive-shape.tsx from the stage's components (examples/components/components):
// their M3 Expressive outlines come from the stage's own shapes.ts, 120 points each, so two shapes blend point for
// point as the stage blends them. Change the shapes or the sequences here and run this again
// (node engine/library/components/generate/shapes.ts).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { shapePoints } from '../../../../examples/components/components/shape-beat/shapes.ts';

/** A shape's outline filling a box `size` wide centred on 0, 0. */
const outline = (name: string, size: number) =>
  'M' +
  shapePoints(name)
    .map(([x, y]) => `${((x * size) / 2).toFixed(1)} ${((y * size) / 2).toFixed(1)}`)
    .join('L') +
  'Z';

const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const FAST = '{md.sys.motion.spring.expressive.spatial.fast}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.slow}';

// <shape-beat>: the stage's default sequence, a morph a beat
const BEAT = ['cookie-9', 'soft-burst', 'clover-8', 'flower', 'gem', 'sunny'];
const beatClock = `const s = t - delay;
          const k = clamp(floor(s / beat), 0, ${BEAT.length - 2});
          const m = max(0, ease('${SPATIAL}', s - k * beat));`;
const beatFn = (ret: string) => `{(t) => {
          ${beatClock}
          return ${ret};
        }}`;
const beatShape = (
  id: string,
  fill: string,
  opacity: string,
) => `      <Morph id="${id}" fill="${fill}" progress=${beatFn('k + m')} rotate=${beatFn('90 * (k + m)')}${opacity}>
${BEAT.map((n) => `        <Path id="${id}-${n}" d="${outline(n, 360)}" />`).join('\n')}
      </Morph>`;

const shapeBeat = `// <shape-beat> (examples/components/components/shape-beat), written by generate/shapes.ts: an M3 Expressive shape that
// morphs through M3's shapes on a beat, each morph on the expressive spatial spring (so it swings a little past and
// settles), turning a quarter more each time, its colour changing between the primary and the tertiary on the effects
// spring; a caption types under it at 18 characters a second.
//
// The shapes are the stage's default sequence (${BEAT.join(', ')}), each the stage's 120-point outline in one <Morph>;
// a different sequence is another run of generate/shapes.ts, since a path cannot be chosen by a string. The colour
// change is the tertiary shape over the primary one, fading in or out (the format has no colour tween). The stage
// calls the start \`start\`: here it is \`delay\` (\`renamed\` in engine/convert-core.ts).
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  caption: { type: 'string', default: 'Any shape your agent can write', group: 'Text', translate: true },
  beat: { type: 'number', default: 0.55, min: 0.1, group: 'Timing' },
  delay: { type: 'number', default: 0.3, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="shape-beat">
    <Group id="shape" y={-61.5} scale={(t) => max(0, ease('${SPATIAL}', t - delay + 0.25))}>
${beatShape('primary', '{md.sys.color.primary}', '')}
${beatShape(
  'tertiary',
  '{md.sys.color.tertiary}',
  `\n        opacity=${beatFn(`(k - floor(k / 2) * 2 === 0 ? 1 : -1) * clamp(ease('${EFFECTS}', s - k * beat), 0, 1) + (k - floor(k / 2) * 2 === 0 ? 0 : 1)`)}`,
)}
    </Group>
    <Text
      id="caption"
      y={208}
      text={caption}
      size={56}
      weight={500}
      lineHeight={1.2}
      color="{md.sys.color.on-surface}"
      typed={(t) => max(0, floor((t - delay - 0.3) * 18))}
    />
  </Group>
);
`;

// <expressive-shape>: the stage's preview sequence
const STEPS = ['cookie-9', 'sunny'];
const expressive = `// <expressive-shape> (examples/components/components/expressive-shape), written by generate/shapes.ts: an M3
// Expressive shape morphing through a sequence of them. \`step\` says where it is: 0 is the first shape, 1 the second,
// and a spring keyframed on \`step\` swings it a little past and back. \`turn\` turns it that many degrees a step, so
// each morph also spins.
//
// The shapes are the stage's preview (${STEPS.join(' to ')}), the stage's 120-point outlines in one <Morph>; another
// sequence is another run of generate/shapes.ts, since a path cannot be chosen by a string. \`step\` and \`grow\` (the stage's
// \`scale\`, renamed in engine/convert-core.ts) below 0 run on the element's own clock as the stage's preview keys them: it springs in at 0.87 s and morphs at 1.4 s. It
// draws in a box \`size\` wide (the stage's element box).
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  step: { type: 'number', default: -1, min: -1, group: 'Shape' },
  turn: { type: 'number', default: 90, group: 'Shape' },
  grow: { type: 'number', default: -1, min: -1, group: 'Shape' },
  size: { type: 'number', default: 480, min: 0, group: 'Shape' },
  color: { type: 'color', default: '{md.sys.color.tertiary}', group: 'Look' },
};

export default () => (
  <Group id="expressive-shape" scale={(t) => (size / 100) * (grow >= 0 ? grow : max(0, ease('${FAST}', t - 0.867)))}>
    <Morph
      id="shape"
      fill={color}
      progress={(t) => (step >= 0 ? step : ease('${SPATIAL}', t - 1.4))}
      rotate={(t) => turn * (step >= 0 ? step : ease('${SPATIAL}', t - 1.4))}
    >
${STEPS.map((n) => `      <Path id="shape-${n}" d="${outline(n, 100)}" />`).join('\n')}
    </Morph>
  </Group>
);
`;

for (const [name, src] of [
  ['shape-beat', shapeBeat],
  ['expressive-shape', expressive],
] as const) {
  const file = path.join(import.meta.dirname, `../${name}.tsx`);
  fs.writeFileSync(file, src);
  // laid out as every file of the repository is
  execFileSync('npx', ['oxfmt', file], { stdio: 'inherit' });
}
