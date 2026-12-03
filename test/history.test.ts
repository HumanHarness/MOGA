// Version history: every change to compositions, assets, templates, the taste and translations is a commit, so a person
// or an agent can see what changed, compare versions and go back. Going back is itself a commit, never a loss.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const agent = { ...ctx, surface: 'mcp' as const, by: { chat: 'c1', message: 'm1' } };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
const title = async () => (await run('get_composition', { name: 'teaser' })).meta.title;

test('a change is a commit that says who made it, with what operation, and what it changed', async () => {
  const before = await title();
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'v2' }] }, agent);
  const log = await run('history', {});
  // the first change also records where the project started
  assert.equal(log.at(-1).op, 'start');
  const c = log[0];
  assert.equal(c.op, 'patch_composition');
  assert.equal(c.author.kind, 'agent');
  assert.deepEqual(c.author.by, { chat: 'c1', message: 'm1' });
  assert.deepEqual(
    c.changes.map((x: any) => x.path),
    ['compositions/teaser.json'],
  );
  const d = await run('diff', { from: log[1].id, to: c.id });
  const field = d.files[0].changes.find((x: any) => x.path === '/meta/title');
  assert.deepEqual([field.before, field.after], [before, 'v2']);
  // history answers the rest from the same call: what a commit changed, a file as it was, what no one has looked at
  const what = await run('history', { commit: c.id });
  assert.ok(JSON.stringify(what).includes('"after":"v2"'), JSON.stringify(what).slice(0, 300));
  assert.equal((await run('history', { commit: log[1].id, path: 'compositions/teaser.json' })).meta.title, before);
  assert.ok(Array.isArray(await run('history', { pending: true })));
  // an operation that changes nothing adds no commit
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'v2' }] });
  assert.equal((await run('history', {})).length, log.length);
});

test('an edit made outside MOGA is recorded before the next operation, as the person', async () => {
  const f = path.join(ctx.project.dir, 'compositions/teaser.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.title = 'by hand';
  fs.writeFileSync(f, JSON.stringify(doc, null, 2) + '\n');
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'v3' }] });
  const [after, outside] = await run('history', {});
  assert.equal(outside.op, 'outside');
  assert.equal(outside.author.kind, 'person');
  assert.equal(after.author.kind, 'person');
});

test('restore goes back to a version as a new commit, so it can be undone too', async () => {
  const log = await run('history', { path: 'compositions/teaser.json' });
  const v2 = log.find((c: any) => c.op === 'patch_composition' && c.author.kind === 'agent');
  await run('restore', { commit: v2.id });
  assert.equal(await title(), 'v2');
  const [r] = await run('history', {});
  assert.equal(r.op, 'restore');
  await run('restore', { commit: r.parent });
  assert.equal(await title(), 'v3');
});

test('before: undoes everything from a commit on, as Cursor goes back to before a message', async () => {
  await run('put_asset', { name: 'extra', asset: { type: 'rect', props: { w: 10, h: 10 } } }, agent);
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'v4' }] }, agent);
  const [last, first] = await run('history', {});
  await run('restore', { commit: first.id, before: true });
  assert.equal(await title(), 'v3');
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'assets/extra.json')), 'an asset added after it is gone again');
  assert.ok(last);
});

test('a snapshot names the current version', async () => {
  const s = await run('snapshot', { name: '给客户的第一版' });
  const [c] = await run('history', { snapshots: true });
  assert.equal(c.id, s.id);
  assert.equal(c.snapshot, '给客户的第一版');
});

test('show reads a file as it was in a commit', async () => {
  const log = await run('history', { path: 'compositions/teaser.json' });
  const v2 = log.findLast((c: any) => c.op === 'patch_composition' && c.author.kind === 'agent');
  const doc = await run('show', { commit: v2.id, path: 'compositions/teaser.json' });
  assert.equal(doc.meta.title, 'v2');
});

test('a conversation turn starts at a checkpoint, and going back to it undoes what the turn did', async () => {
  const { checkpoint } = await import('../ops/history.ts');
  const at = checkpoint(ctx.project);
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'turn' }] }, agent);
  await run('restore', { commit: at });
  assert.notEqual(await title(), 'turn');
  // nothing changed since: the checkpoint is the version the project is at
  assert.equal(checkpoint(ctx.project), (await run('history', { limit: 1 }))[0].id);
});

test('a restore says which version it went back to', async () => {
  const [last] = await run('history', {});
  await run('restore', { commit: last.id, before: true });
  const [r] = await run('history', {});
  assert.match(r.message, /^回到「.+」之前$/);
});

test('comments outlive versions: going back keeps every note as it is now', async () => {
  const [head] = await run('history', {});
  const note = await run('add_note', { composition: 'teaser', t: 1, text: '后来加的批注' });
  await run('restore', { commit: head.id });
  const notes = await run('list_notes', { composition: 'teaser' });
  assert.ok(notes.some((n: any) => n.id === note.id));
});
