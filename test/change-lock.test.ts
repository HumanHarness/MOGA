// A change reads the project under the same lock its writes take. Files are written in place (history.exclusive
// serialises the writers across processes), so a change that read a composition while another process, holding the
// lock, was half way through writing it saw half a file and failed: two assignments of an orchestrator editing one
// composition at once (orchestrate.test.ts) did, now and then. Here the other process is played by a lock held in
// this one, with the file half written, so the moment is not left to timing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('a change waits for a write under way in another process, and never reads its half-written file', async () => {
  const dir = tmpProject();
  // an agent's turn: a change it makes reads the composition as it was first (to remind it of what the person decided)
  const ctx = { ...createContext(dir), surface: 'mcp' as const, by: { chat: 'c1', message: 'm1' } };
  const file = path.join(dir, 'compositions', 'teaser.json');
  const whole = fs.readFileSync(file, 'utf8');
  let finish!: () => void;
  const writing = new Promise<void>((ok) => (finish = ok));
  // the other process: it holds the project's lock and has written half of the composition so far
  const other = history.exclusiveDir(dir, async () => {
    fs.writeFileSync(file, whole.slice(0, Math.floor(whole.length / 2)));
    await writing;
    fs.writeFileSync(file, whole);
  });
  while (!fs.existsSync(path.join(dir, 'history', 'lock'))) await pause(5);
  let settled = false;
  const edit = registry.run('edit_elements', { composition: 'teaser', elements: [{ element: 'cta', props: { y: 600 } }] }, ctx).finally(() => (settled = true));
  await pause(150);
  // it waits for the lock instead of reading (and failing on) the half-written file
  assert.equal(settled, false);
  finish();
  await other;
  await edit;
  const doc = await registry.run('get_composition', { name: 'teaser', element: 'cta' }, ctx);
  assert.match(JSON.stringify(doc), /"y":600/);
});
