// MOGA Hub on this computer, with the example components (examples/components, 0.x: listed for MOGAs before 1.0) and
// two official packs as shared layers (callouts, data-motion: the 图层 chip, docs/decisions/hub.md#shared-layers)
// published to it, previews and all.
// node scripts/hub-local.ts [--port 8788] [--sign-in-as <name>] [--projects] [--no-covers]; then run the Studio or `moga` with
// MOGA_HUB_URL=http://127.0.0.1:8788 (MOGA_BETA_URL: where it checks invite passes). --sign-in-as answers sign-in without a browser, as that person. --projects also
// publishes the official samples (@moga/sample, @moga/sample-en: scripts/sample-package.ts) and two example projects to
// the Marketplace as MOGA's own project packages, covers and all.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, fakeWorkos, r2, serve } from '../hub/local.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { SAMPLES } from './sample-package.ts';
import { PACKS, sourcePackage } from './official-package.ts';

const at = process.argv.indexOf('--port');
const port = at > 0 ? Number(process.argv[at + 1]) : 8788;
const token = 'local';
const as = process.argv.indexOf('--sign-in-as');
const person = as > 0 ? process.argv[as + 1] : '';
const workos = person ? await fakeWorkos({ id: 'user_local', email: 'you@example.com', first_name: person }) : null;
// MOGA_BETA_URL: the invite codes a Marketplace creator redeems (hub/creators.ts), from a copy of trymoga.app
const { url } = await serve(
  { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: token, WORKOS_CLIENT_ID: 'client_local', WORKOS_API: workos?.url, BETA_URL: process.env.MOGA_BETA_URL },
  port,
);
process.env.MOGA_HUB_URL = url;
process.env.MOGA_HUB_TOKEN = token;

// a copy, so packing (which renders previews into out/) leaves the example alone
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-hub-'));
fs.cpSync(path.join(REPO, 'examples/components'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
for (const tag of fs.readdirSync(path.join(dir, 'components')).sort()) {
  const r = (await registry.run('hub_publish', { tag, version: '1.0.0', name: `@moga/${tag}` }, ctx)) as { name: string; warnings?: string[] };
  console.log(`published ${r.name}${r.warnings?.length ? ` (${r.warnings.join('; ')})` : ''}`);
}
// shared layers: each component of an official pack in the engine's format is one (--no-covers: without drawing them)
for (const id of ['callouts', 'data-motion']) {
  const pack = PACKS[id]!;
  await sourcePackage(pack, path.join(REPO, 'engine/library', pack.folder), '2.0.0', true, [], { covers: !process.argv.includes('--no-covers') });
}
if (process.argv.includes('--projects')) {
  // the official samples first (the start screen pins one), then other example projects
  for (const sample of SAMPLES) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-hub-project-'));
    fs.cpSync(path.join(REPO, sample.dir), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}golden`) });
    const { dir: _dir, ...input } = sample;
    const r = (await registry.run('hub_publish', { whole_project: true, version: '1.0.0', ...input }, createContext(copy))) as { name: string };
    console.log(`published the sample ${sample.title} as ${r.name}`);
  }
  for (const name of ['tobs', 'launch']) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-hub-project-'));
    fs.cpSync(path.join(REPO, 'examples', name), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}golden`) });
    const c = createContext(copy);
    const title = JSON.parse(fs.readFileSync(path.join(copy, 'moga.json'), 'utf8')).name ?? name;
    const r = (await registry.run('hub_publish', { whole_project: true, version: '1.0.0', name: `@moga/${name}`, title }, c)) as { name: string };
    console.log(`published the project ${title} as ${r.name}`);
  }
}
delete process.env.MOGA_HUB_TOKEN;
console.log(`MOGA Hub on ${url}${person ? ` (sign-in answers as ${person})` : ''}`);
