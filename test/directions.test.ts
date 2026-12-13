import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

const file = 'compositions/teaser.json';
const second = 'compositions/teaser-slash.json';
function project(dir = tmpProject()) {
  const ctx = createContext(dir);
  const run = (op: string, input: Record<string, unknown>): Promise<any> => registry.run(op, input, ctx);
  const list = (path = file) => run('list_directions', { path });
  const snapshot = async (name: string): Promise<string> => (await run('snapshot', { name })).id;
  const fork = (direction: string, commit: string, source?: string) =>
    run('fork_direction', { path: file, direction, commit, intent: 'try ' + direction, source });
  const save = (direction: string, expected: string, commit: string, feedback_id?: string) =>
    run('save_direction', { path: file, direction, expected, commit, feedback_id });
  return { dir, run, list, snapshot, fork, save };
}

test('four directions retain independent edits, fork points and a choice without new taste evidence', async () => {
  const { dir, run, list, snapshot, fork, save } = project();
  const base = await snapshot('shared');
  const objects = () => fs.readdirSync(path.join(dir, 'history/objects'));
  const shared = objects();
  const names = ['A', 'B', 'C', 'D'];
  await Promise.all(names.map((name) => fork(name, base)));
  assert.deepEqual(objects(), shared);
  assert.equal((await run('history', {}))[0].id, base);
  const versions: string[] = [];
  const feedback: string[] = [];
  for (const name of names) {
    await run('restore', { commit: base, paths: [file] });
    await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: name }] });
    const commit = (await run('history', {}))[0].id;
    versions.push(commit);
    const note = await run('add_note', { composition: 'teaser', t: 1, text: 'Keep option ' + name });
    feedback.push(note.id);
    await save(name, base, commit, note.id);
  }
  const before = await run('list_examples', {});
  const choice = { path: file, direction: 'A', commit: versions[0], feedback_id: feedback[0] };
  await run('choose_direction', choice);
  const log = () => fs.readFileSync(path.join(dir, 'history/directions.jsonl'), 'utf8');
  const chosen = log();
  assert.ok(!chosen.includes('Keep option'));
  await run('choose_direction', choice);
  assert.equal(log(), chosen);
  assert.equal((await run('get_composition', { name: 'teaser' })).meta.title, 'D');
  assert.deepEqual(await run('list_examples', {}), before);
  assert.deepEqual(
    (await list()).directions.map((d: { head: string }) => d.head),
    versions,
  );
  for (const [idx, commit] of versions.entries()) {
    assert.equal((await run('history', { path: file, commit })).meta.title, names[idx]);
  }
  const later = await snapshot('new option for A');
  await save('A', versions[0], later);
  await fork('E', versions[0], 'A');
  const result = await project(dir).list();
  assert.deepEqual(result.choice, choice);
  assert.equal(result.directions[0].head, later);
  assert.deepEqual(result.directions[0].versions[1], { commit: versions[0], feedback_id: feedback[0] });
  assert.equal(result.directions[4].source, 'A');
  assert.equal(result.directions[4].base, versions[0]);
  assert.deepEqual(await list(second), { directions: [], choice: null });
  await run('restore', { commit: result.choice.commit, paths: [file] });
  assert.equal((await run('get_composition', { name: 'teaser' })).meta.title, 'A');
  await run('undo', {});
  assert.equal((await run('get_composition', { name: 'teaser' })).meta.title, 'D');
  assert.deepEqual(await list(), result);
});

test('competing saves cannot silently replace the other head', async () => {
  const { fork, snapshot, list, save, dir } = project();
  const base = await snapshot('base');
  await fork('A', base);
  const one = await snapshot('one');
  const two = await snapshot('two');
  const both = await Promise.allSettled([save('A', base, one), project(dir).save('A', base, two)]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(String(both.find((r) => r.status === 'rejected')?.reason), /moved to/);
  assert.equal((await list()).directions[0].versions.length, 2);
});

test('an invalid fork, stale save or unrelated choice leaves every direction intact', async () => {
  const { fork, snapshot, list, save, run } = project();
  const base = await snapshot('base');
  const other = await snapshot('unrelated');
  await fork('A', base);
  const before = await list();
  await assert.rejects(fork('B', base.slice(0, -1)), /full commit/);
  await assert.rejects(fork('A', base), /already exists/);
  await assert.rejects(fork('B', other, 'A'), /does not retain/);
  await assert.rejects(save('A', base, base), /Already retained/);
  await assert.rejects(save('A', other, base), /moved to/);
  await assert.rejects(run('choose_direction', { path: file, direction: 'A', commit: other }), /does not retain/);
  const unrelated = await run('add_note', { composition: 'teaser-slash', t: 1, text: 'Other' });
  await assert.rejects(save('A', base, other, unrelated.id), /another composition/);
  const input = { direction: 'B', intent: 'test', commit: base };
  await assert.rejects(run('fork_direction', { ...input, path: 'compositions/absent.tsx' }), /No tracked composition/);
  await assert.rejects(run('fork_direction', { ...input, path: 'moga.json' }), /invalid input/);
  await assert.rejects(run('fork_direction', { ...input, path: file, from: 1, to: 10 }), /invalid input/);
  assert.deepEqual(await list(), before);
});

test('a nested composition from a TSX-aware history can be retained without touching working files', async () => {
  const { snapshot, dir, run, list } = project();
  await snapshot('starting point');
  // Model the incoming record independently of which file extensions this build tracks.
  const nested = 'compositions/shots/two.tsx';
  const text = '<Composition id="two"/>';
  const hash = createHash('sha256').update(text).digest('hex');
  fs.writeFileSync(path.join(dir, 'history/objects', hash), text);
  const entry = { id: 'recorded-tsx', tree: { [nested]: hash }, changes: [] };
  fs.appendFileSync(path.join(dir, 'history/commits.jsonl'), JSON.stringify(entry) + '\n');
  const params = { path: nested, direction: 'B', commit: entry.id, intent: 'change lighting' };
  await run('fork_direction', params);
  assert.equal((await list(nested)).directions[0].head, entry.id);
  assert.equal(fs.existsSync(path.join(dir, nested)), false);
  for (const invalid of ['../two.tsx', 'a//b.tsx', 'a/./two.tsx', 'shots/../other.tsx', 'shots\\two.tsx', 'a.graph.json']) {
    await assert.rejects(run('fork_direction', { ...params, path: 'compositions/' + invalid }), /invalid input/);
  }
});
