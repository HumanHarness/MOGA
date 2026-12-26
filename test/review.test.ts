// Reviewing a change element by element: an agent turn that touched several layers is shown unit by unit, a person
// keeps one and takes another back (alone, with what else the turn did left as it is), and a reason becomes a note.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(filmProject());
const agent = { ...createContext(ctx.project.dir), surface: 'mcp' as const };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
after(() => {
  ctx.renderer.close();
  agent.renderer.close();
});
test("an agent outside MOGA's conversations: its run of commits is one batch to review, until anyone else changes something", async () => {
  const outside = { ...createContext(ctx.project.dir), surface: 'mcp' as const, client: 'claude-code', session: 'sA' };
  const other = { ...createContext(ctx.project.dir), surface: 'mcp' as const, client: 'cursor', session: 'sB' };
  // everything before is decided, so only what follows waits
  for (const b of await run('pending_changes', {})) await run('review_change', { from: b.from, to: b.to, decision: 'accept' });
  assert.deepEqual(await run('pending_changes', {}), []);
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 190 } }, outside);
  await run('set_props', { composition: 'teaser', layer: 'url', props: { size: 28 } }, outside);
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { y: 470 } }); // the person
  await run('set_props', { composition: 'teaser', layer: 'url', props: { size: 36 } }, other);
  const b = await run('pending_changes', {});
  assert.equal(b.length, 2);
  assert.equal(b[0].client, 'cursor', 'newest first');
  // two layers; url was changed again since by the other agent, so only the logo still waits on this batch
  assert.equal(b[1].units, 2);
  assert.deepEqual(
    b[1].pending.map((u: { id: string }) => u.id),
    ['c:teaser/endcard/logo'],
  );
  assert.equal(b[1].client, 'claude-code');
  assert.equal(b[1].surface, 'mcp');
  const later = await run('changes', { from: b[1].from, to: b[1].to });
  assert.equal(later.units.find((u: { id: string }) => u.id === 'c:teaser/endcard/url').now, 'moved');
  await run('review_change', { from: b[0].from, to: b[0].to, decision: 'accept' });
  assert.deepEqual(
    (await run('pending_changes', {})).map((x: { client?: string }) => x.client),
    ['claude-code'],
  );
  // kept from the history, one step at a time: it counts in the batch too
  const [left] = await run('pending_changes', {});
  await run('review_change', { commit: left.commits[0], decision: 'accept' });
  assert.deepEqual(await run('pending_changes', {}), []);
  outside.renderer.close();
  other.renderer.close();
});

test('a change cannot name feedback that is not there; clips are kept at 720p unless set lower', async () => {
  await assert.rejects(run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 240 }, feedback: ['nope'] }, agent), /no feedback "nope"/);
  assert.equal((await run('clip_height', {})).height, 720);
  assert.equal((await run('clip_height', { height: 480 })).height, 480);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).clipHeight, 480);
  await run('clip_height', { height: 720 });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).clipHeight, undefined);
});

test('feedback written on a step of the history names that step', async () => {
  const step = (await run('history', { limit: 1 }))[0].id;
  const n = await run('add_note', { composition: 'teaser', t: 1, text: '这一步改太多了', about: step });
  assert.equal(n.about, step);
  const listed = ((await run('list_notes', { composition: 'teaser' })) as { id: string; about?: string }[]).find((x) => x.id === n.id);
  assert.equal(listed!.about, step);
  await assert.rejects(run('add_note', { composition: 'teaser', t: 1, text: 'x', about: 'nope' }));
});
