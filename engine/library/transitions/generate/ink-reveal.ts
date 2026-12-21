// Writes ../ink-reveal.tsx from the stage's component (examples/transitions/components/ink-reveal): its drops (dropsOf)
// are worked out per drop by expressions, each a uniform array element, and its fragment shader draws the joined field
// as the stage's does. Edit the stage's shader or drops there and this again (node engine/library/transitions/generate/ink-reveal.ts).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MAX = 24;
const ROLES: Record<string, string> = {
  primary: 'primary',
  tertiary: 'tertiary',
  secondary: 'secondary',
  inverse: 'inverse-surface',
  surface: 'surface-container-highest',
};
const colour =
  ['tertiary', 'secondary', 'inverse', 'surface'].map((n) => `palette === '${n}' ? '{md.sys.color.${ROLES[n]}}'`).join(' : ') + ` : '{md.sys.color.primary}'`;

/** Drop i: where it lands (fractions of the frame) and its radius on the way in (`ink`) or out (`hole`), 0 while it
 * has not landed or is beyond `drops`; the stage's dropsOf and renderAt. */
const drop = (i: number, ret: string) => `{(t) => {
        const s = round(seed);
        const x = ${i === 0 ? '0.42 + 0.16 * hash(s, 1)' : `0.05 + 0.9 * hash(s + ${i}, 2)`};
        const y = ${i === 0 ? '0.4 + 0.2 * hash(s, 3)' : `0.05 + 0.9 * hash(s + ${i}, 4)`};
        const at = ${i === 0 ? '0' : `0.5 * hash(s + ${i}, 5)`};
        const size = 0.7 + 0.6 * hash(s + ${i}, 6);
        const reach = hypot(max(x, 1 - x) * 1920, max(y, 1 - y) * 1080) * 1.08;
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const on = clamp(round(drops), 3, ${MAX}) > ${i} ? 1 : 0;
        const ink = min(reach, ease('inOutQuart', clamp((cover - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (cover >= 1 ? reach : 0));
        const hole = min(reach, ease('inOutQuart', clamp((reveal - at) / (1 - at), 0, 1), 1) * 2203 * 0.55 * size + (reveal >= 1 ? reach : 0));
        return ${ret};
      }}`;

const uniforms = Array.from(
  { length: MAX },
  (_, i) => `      uX_${i}=${drop(i, 'x * 1920')}
      uY_${i}=${drop(i, 'y * 1080')}
      uI_${i}=${drop(i, 'on * ink')}
      uO_${i}=${drop(i, 'on * hole')}
      uF_${i}=${drop(i, 'on * (ink >= reach / 1.08 ? 1 : 0)')}`,
).join('\n');

const src = `// <ink-reveal> (examples/transitions/components/ink-reveal), written by generate/ink-reveal.ts: ink blooms across the
// frame. Drops land one after another (seeded, so every render matches), spread and run together like ink in water
// until the frame is one colour; the cut happens under it, then the ink is eaten away by blooms of the new shot, which
// run together the same way. Place it over the whole frame, on top, centred on the cut (about 1.2 s, the cut at its
// middle).
//
// The stage's distance field, a smooth minimum of the drops' distances (bridging drops closer than 96 px) cut to an edge
// one pixel wide, is the same fragment shader here. Its drops come in as uniform arrays worked out by expressions with
// the stage's hash: where each lands (uX, uY), its radius in (uI) and out (uO), and whether it has reached the far
// corner (uF: the ink is whole). Each is a vec4 array read at .x: an array of floats does not validate in a uniform buffer. \`progress\` below 0 runs on the element's clock; keyed 0 → 1 it covers and 1 → 2 it
// uncovers.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};
export const params = {
  drops: { type: 'number', default: 9, min: 3, max: ${MAX}, group: 'Look' },
  seed: { type: 'number', default: 7, group: 'Look' },
  palette: { type: 'string', default: 'primary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Shader
    id="ink"
    w={1920}
    h={1080}
    resolution={1}
    uCol={${colour}}
${uniforms}
    frag={\`
precision highp float;
uniform vec2 uRes;
uniform vec3 uCol;
uniform vec4 uX[${MAX}];
uniform vec4 uY[${MAX}];
uniform vec4 uI[${MAX}];
uniform vec4 uO[${MAX}];
uniform vec4 uF[${MAX}];
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (1080.0 / uRes.y);
  float a = 1e5;
  float b = 1e5;
  float full = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    full = max(full, uF[i].x);
    vec2 c = vec2(uX[i].x, uY[i].x);
    if (uI[i].x > 0.0) a = smin(a, length(p - c) - uI[i].x, 96.0);
    if (uO[i].x > 0.0) b = smin(b, length(p - c) - uO[i].x, 96.0);
  }
  if (full > 0.5) a = -1e5;
  float px = 1080.0 / uRes.y;
  float ink = clamp(0.5 - a / px, 0.0, 1.0) * clamp(0.5 + b / px, 0.0, 1.0);
  gl_FragColor = vec4(uCol * ink, ink);
}
\`}
  />
);
`;
fs.writeFileSync(path.join(import.meta.dirname, '../ink-reveal.tsx'), src);
// laid out as every file of the repository is
execFileSync('npx', ['oxfmt', path.join(import.meta.dirname, '../ink-reveal.tsx')], { stdio: 'inherit' });
