// The motion components (examples/motion: title-card, lower-third, list-reveal, quote-card, end-card, subtitle-track and
// the motion-cards guide that teaches an agent to place and key them) as one bundle, @moga/motion: packs the library
// folder "motion" into out/packages/, imports it into each project named, and with --publish sends it to MOGA Hub
// (MOGA_HUB_TOKEN, or a hub_sign_in session).
//   node scripts/motion-package.ts [--version 1.0.0] [--publish] [project…]
// Each component builds alone with its own copy of motion.ts, so the copies must stay the same: this refuses to pack
// when they differ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const SRC = path.join(REPO, 'examples/motion');
const OUT = path.join(REPO, 'out/packages');
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, v && !v.startsWith('--') ? 2 : 1);
  return v && !v.startsWith('--') ? v : 'true';
};
const version = flag('--version') ?? '1.0.0';
const publish = flag('--publish') === 'true';

const comps = path.join(SRC, 'components');
const copies = fs.readdirSync(comps).map((t) => [t, fs.readFileSync(path.join(comps, t, 'motion.ts'), 'utf8')] as const);
const differ = copies.filter(([, text]) => text !== copies[0]![1]);
if (differ.length) throw new Error(`motion.ts differs in ${differ.map(([t]) => t).join(', ')} from ${copies[0]![0]}: copy one over the others`);

const meta = {
  folder: 'motion',
  version,
  name: '@moga/motion',
  title: 'Motion components',
  description:
    'Title card, lower third, list reveal, quote, end card and subtitles: each one element with its craft built in (reading-time holds, staggered entrances, fast exits) and a few props to keyframe, with the guide that teaches an agent to use them.',
};

// pack from a copy, so the covers it renders land outside the example
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-motion-'));
fs.cpSync(SRC, scratch, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const packer = createContext(scratch);
let file: string;
if (publish) {
  const r = (await registry.run('hub_publish', meta, packer)) as { name: string; version: string; file: string };
  file = path.resolve(scratch, r.file);
  console.log(`published ${r.name}@${r.version}`);
} else file = path.resolve(scratch, ((await registry.run('pack_folder', meta, packer)) as { file: string }).file);
await packer.renderer.close();
fs.mkdirSync(OUT, { recursive: true });
const kept = path.join(OUT, path.basename(file));
fs.copyFileSync(file, kept);
fs.rmSync(scratch, { recursive: true, force: true });
console.log(`packed ${path.relative(REPO, kept)}`);

for (const dir of args) {
  const ctx = createContext(path.resolve(dir));
  const r = (await registry.run('import_package', { path: kept, replace: true }, ctx)) as Record<string, unknown>;
  console.log(`${dir}: ${JSON.stringify(r.items ?? r.status ?? 'imported')}`);
  await ctx.renderer.close();
}
