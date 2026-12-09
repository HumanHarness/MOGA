// Bundles live.ts into live.js for the page, with the natives' sources (MOGA's own components, their kit, the icons,
// the type scale, m3e-shape's point tables and schema) imported statically through natives.gen.ts.
//   node build.ts
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
const here = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(here, '../../../../..');
const comps = path.join(repo, 'bench/native-render/components');
const rel = (f: string) => JSON.stringify(path.relative(here, f).replace(/^(?!\.)/, './'));
const tags = fs.readdirSync(comps).filter((t) => fs.existsSync(path.join(comps, t, 'component.json')));
const lines = [
  `import * as kit from ${rel(path.join(comps, 'kit.js'))};`,
  `import { ICONS } from ${rel(path.join(repo, 'examples/sample/components/m3e-shape/icons.ts'))};`,
  `import { shapePoints } from ${rel(path.join(repo, 'examples/sample/components/m3e-shape/shapes.ts'))};`,
  `import shapeSchema from ${rel(path.join(repo, 'examples/sample/components/m3e-shape/schema.json'))};`,
  `import css from ${rel(path.join(repo, 'runtime/m3e.css'))};`,
];
const entries = tags.map((t, i) => {
  const spec = JSON.parse(fs.readFileSync(path.join(comps, t, 'component.json'), 'utf8'));
  lines.push(`import spec${i} from ${rel(path.join(comps, t, 'component.json'))};`);
  if (spec.script) lines.push(`import { frame as frame${i} } from ${rel(path.join(comps, t, spec.script))};`);
  return `{ tag: ${JSON.stringify(t)}, spec: spec${i}${spec.script ? `, frame: frame${i}` : ''} }`;
});
lines.push(`export const source = { components: [${entries.join(', ')}], kit, icons: ICONS, css, shapePoints, shapeSchema };`);
fs.writeFileSync(path.join(here, 'natives.gen.ts'), lines.join('\n') + '\n');
await build({
  entryPoints: [path.join(here, 'live.ts')],
  outfile: path.join(here, 'live.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  loader: { '.css': 'text' },
  external: ['node:*', '*/ops/project.ts'],
  logLevel: 'warning',
});
console.log('live.js', (fs.statSync(path.join(here, 'live.js')).size / 1024).toFixed(0), 'KB');
