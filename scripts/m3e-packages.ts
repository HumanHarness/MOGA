// M3 Expressive's elements as component packages: packs each folder in packages/m3e/ as @m3e/<name> (m3e-button →
// @m3e/button) into out/packages/m3e/, and imports them into each project named, replacing an older version.
//   node scripts/m3e-packages.ts [project…]     e.g. examples/sample examples/sample-en examples/tobs
//   node scripts/m3e-packages.ts --publish      also publishes each to MOGA Hub as MOGA (MOGA_HUB_TOKEN; MOGA_HUB_URL for
//                                               another Hub), so a project from before MOGA stopped shipping them can
//                                               hub_import @m3e/<name> back
// Each folder builds alone (its own m3e.ts, icons.ts and shapes.ts), so the copies of those shared files must stay the
// same: this refuses to pack when they differ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import pkg from '../package.json' with { type: 'json' };
import { actAsMoga } from '../ops/hub.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const SRC = path.join(REPO, 'packages/m3e');
const OUT = path.join(REPO, 'out/packages/m3e');
const tags = fs.readdirSync(SRC).filter((t) => fs.statSync(path.join(SRC, t)).isDirectory());

// the shared files, identical in every folder that has them
for (const shared of ['m3e.ts', 'icons.ts', 'shapes.ts']) {
  const copies = tags.filter((t) => fs.existsSync(path.join(SRC, t, shared))).map((t) => [t, fs.readFileSync(path.join(SRC, t, shared), 'utf8')] as const);
  const differ = copies.filter(([, text]) => text !== copies[0]![1]);
  if (differ.length) throw new Error(`${shared} differs in ${differ.map(([t]) => t).join(', ')} from ${copies[0]![0]}: copy one over the others`);
}

// pack each from a scratch project that holds only it
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-m3e-'));
fs.writeFileSync(path.join(scratch, 'moga.json'), JSON.stringify({ name: 'm3e', lang: 'en' }));
fs.cpSync(SRC, path.join(scratch, 'components'), { recursive: true });
const packer = createContext(scratch);
fs.mkdirSync(OUT, { recursive: true });
const files: string[] = [];
const publish = process.argv.includes('--publish');
if (publish && !process.env.MOGA_HUB_TOKEN) throw new Error("publishing as MOGA needs MOGA's admin token in MOGA_HUB_TOKEN");
if (publish) actAsMoga();
const version = pkg.version.replace(/-.*/, '');
for (const tag of tags) {
  const r = (await registry.run('pack_component', { tag, version, name: `@m3e/${tag.replace(/^m3e-/, '')}`, to: OUT }, packer)) as {
    file: string;
  };
  files.push(path.resolve(scratch, r.file));
  console.log(`packed ${path.relative(REPO, path.resolve(scratch, r.file))}`);
  if (publish) {
    const p = (await registry.run('hub_publish', { tag, version, name: `@m3e/${tag.replace(/^m3e-/, '')}`, tags: ['m3e', 'material'] }, packer)) as {
      name: string;
      version: string;
    };
    console.log(`published ${p.name}@${p.version}`);
  }
}
await packer.renderer.close();
fs.rmSync(scratch, { recursive: true, force: true });

for (const dir of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
  const ctx = createContext(path.resolve(dir));
  for (const f of files) {
    const r = (await registry.run('import_package', { path: f, replace: true }, ctx)) as { tag: string; status?: string };
    console.log(`${dir}: ${r.tag} ${r.status ?? 'imported'}`);
  }
  await ctx.renderer.close();
}
