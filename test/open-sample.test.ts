// open_sample: MOGA's sample, for a person to try things on, opened by an agent in one call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject, jsonProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
// no network: a copy on this computer is enough
process.env.MOGA_HUB_URL = 'http://127.0.0.1:1';
const ctx = createContext(filmProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('open_sample opens the copy here again, its films ready to work on though it was kept in JSON', async () => {
  const dir = jsonProject();
  const config = path.join(dir, 'moga.json');
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), from: { package: '@moga/sample', version: '1.0.0' } }));
  await run('open_project', { dir });
  const p = await run('open_sample', { lang: 'zh' });
  assert.equal(fs.realpathSync(p.dir), fs.realpathSync(dir));
  assert.ok(p.films.includes('teaser'), p.films.join());
  // the other language's is another package, not here
  await assert.rejects(run('open_sample', { lang: 'en' }));
  await run('forget_project', { id: p.id });
});
