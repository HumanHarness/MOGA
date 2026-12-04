// MOGA Hub on this computer, with the example components (examples/components) published to it, previews and all.
// node scripts/hub-local.ts [--port 8788] [--sign-in-as <name>] [--projects]; then run the Studio or `moga` with
// MOGA_HUB_URL=http://127.0.0.1:8788. --sign-in-as answers sign-in without a browser, as that person. --projects also
// publishes example projects to the Marketplace as MOGA's own project packages, covers and all.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, fakeWorkos, r2, serve } from '../hub/local.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';

const at = process.argv.indexOf('--port');
const port = at > 0 ? Number(process.argv[at + 1]) : 8788;
const token = 'local';
const as = process.argv.indexOf('--sign-in-as');
const person = as > 0 ? process.argv[as + 1] : '';
const workos = person ? await fakeWorkos({ id: 'user_local', email: 'you@example.com', first_name: person }) : null;
const { url } = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: token, WORKOS_CLIENT_ID: 'client_local', WORKOS_API: workos?.url }, port);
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
if (process.argv.includes('--projects'))
  for (const name of ['sample-en', 'tobs', 'launch']) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-hub-project-'));
    fs.cpSync(path.join(REPO, 'examples', name), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}golden`) });
    const c = createContext(copy);
    const title = JSON.parse(fs.readFileSync(path.join(copy, 'moga.json'), 'utf8')).name ?? name;
    const r = (await registry.run('hub_publish', { whole_project: true, version: '1.0.0', name: `@moga/${name}`, title }, c)) as { name: string };
    console.log(`published the project ${title} as ${r.name}`);
  }
delete process.env.MOGA_HUB_TOKEN;
console.log(`MOGA Hub on ${url}${person ? ` (sign-in answers as ${person})` : ''}`);
