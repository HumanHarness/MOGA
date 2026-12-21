// Writes ../footage-shot.tsx from the stage's component (examples/footage/components/footage-shot): its shaders are
// copied as they are, so edit them there and run this again (node engine/library/footage/generate/footage-shot.ts).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const repo = path.resolve(import.meta.dirname, '../../../..');
const src = fs.readFileSync(path.join(repo, 'examples/footage/components/footage-shot/component.ts'), 'utf8');
const shader = fs.readFileSync(path.join(repo, 'examples/footage/components/footage-shot/shader.ts'), 'utf8');
const lit = (name: string, text: string): string => new RegExp('(?:export )?const ' + name + ' = `([\\s\\S]*?)`;').exec(text)![1]!;
const NOISE = lit('NOISE', shader);
const COMMON = lit('COMMON', src);
const shots = {
  'glass-blobs': 'BLOBS',
  'chrome-rings': 'RINGS',
  'leaf-shadows': 'LEAVES',
  'water-caustics': 'WATER',
  'paper-light': 'PAPER',
  'bokeh-night': 'BOKEH',
};
for (const v of Object.values(shots)) if (lit(v, src).includes('`') || lit(v, src).includes('${')) throw new Error(v);
const out: string[] = [];
out.push(`// <footage-shot> (examples/footage/components/footage-shot), written by generate/footage-shot.ts: the source of @moga/footage's clips, one looping fragment
// shader per shot. Generated from that component's own shaders (the runner's noise, the shared helpers, then the shot),
// with the same uniforms: uA is the loop's phase, 2π·t/loop. Each shot is its own <Shader>, drawn only when it is the one
// named; an unknown name draws glass-blobs, as the stage does.
// prettier-ignore
export const meta = {"preview":{"duration":10}};
export const params = {
  shot: { type: 'string', default: 'glass-blobs', group: 'Look' },
  loop: { type: 'number', default: 10, min: 1, group: 'Timing' },
};

export default () => (
  <Group id="shots">`);
const names = Object.keys(shots);
for (const [shot, v] of Object.entries(shots)) {
  const when =
    shot === 'glass-blobs'
      ? `when={(t) => shot === 'glass-blobs' || (${names
          .slice(1)
          .map((n) => `shot !== '${n}'`)
          .join(' && ')})}`
      : `when={(t) => shot === '${shot}'}`;
  out.push(`    <Shader
      id=${JSON.stringify(shot)}
      w={1920}
      h={1080}
      resolution={1}
      ${when}
      uA={(t) => ((t - floor(t / max(1, loop)) * max(1, loop)) / max(1, loop)) * 2 * PI}
      frag={\`${NOISE}${COMMON}${lit(v, src)}\`}
    />`);
}
out.push(`  </Group>
);
`);
fs.writeFileSync(path.join(repo, 'engine/library/footage/footage-shot.tsx'), out.join('\n'));
// laid out as every file of the repository is
execFileSync('npx', ['oxfmt', path.join(repo, 'engine/library/footage/footage-shot.tsx')], { cwd: repo, stdio: 'inherit' });
