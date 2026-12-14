import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { scan } from '../ops/cloud.ts';
import * as history from '../ops/history.ts';
import { REPO } from './helpers.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-branches-'));
process.env.MOGA_HOME = path.join(root, 'home');
after(() => fs.rmSync(root, { recursive: true, force: true }));
const entry = 'compositions/main.tsx';
const child = 'compositions/nested/layers.tsx';
const nested = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const main = `import Layers from './nested/layers.tsx';
export default (
  <Composition id="main" width={1280} height={720} fps={30} duration={3}>
    <Layers id="one" />
    <Layers id="two" />
  </Composition>
);
`;

async function fixture(missing = false) {
  const dir = fs.mkdtempSync(path.join(root, 'project-'));
  const file = (rel: string) => path.join(dir, rel);
  fs.mkdirSync(file('compositions/nested'), { recursive: true });
  fs.writeFileSync(file('moga.json'), '{"name":"Test"}');
  fs.writeFileSync(file(entry), main);
  if (!missing) fs.writeFileSync(file(child), nested);
  const ctx = createContext(dir);
  after(() => ctx.renderer.close());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const base = (await run('snapshot', { name: 'start' })).id;
  const fork = (branch: string) => run('fork_branch', { branch, base });
  const read = (branch: string, version?: string) => run('read_branch', { branch, path: entry, ...(version && { version }) });
  const edit = (branch: string, expected: string, radius: number) =>
    run('set_branch_attr', { branch, expected, path: child, element: 'bar', attr: 'radius', value: '{' + radius + '}' });
  const adopt = (branch: string, expected: string, composition = 'main') =>
    registry.run('adopt_branch', { branch, expected, composition, message: 'Use ' + branch }, { ...ctx, surface: 'http' });
  return { dir, file, run, base, fork, read, edit, adopt, ctx, project: ctx.project };
}

test('two branches keep separate versions of a nested composition and share unchanged objects', async () => {
  const { dir, file, run, base, fork, read, edit, project } = await fixture();
  await run('set_tsx_attr', { path: child, element: 'bar', attr: 'radius', value: '{15}' });
  const log = fs.readFileSync(file('history/commits.jsonl'));
  const objects = fs.readdirSync(file('history/objects'));
  const undo = history.undoState(project);
  assert.equal((await fork('a')).head, base);
  assert.equal((await fork('b')).head, base);
  assert.ok(!fs.existsSync(file('history/branches/objects')));
  const a = await edit('a', base, 10);
  const b = await edit('b', base, 20);
  assert.notEqual(a.head, b.head);
  const a2 = await edit('a', a.head, 20);
  assert.notEqual(a2.head, b.head);
  assert.equal(fs.readdirSync(file('history/branches/objects')).length, 2, 'same bytes stored only once');
  assert.equal((await read('a', base)).files[child], nested);
  assert.match((await read('a', a.head)).files[child], /radius=\{10\}/);
  assert.match((await read('b')).files[child], /radius=\{20\}/);
  assert.deepEqual((await read('a')).versions, [base, a.head, a2.head]);
  assert.equal((await read('a')).files[entry], main);
  await assert.rejects(read('b', a.head), /does not retain/);
  await assert.rejects(edit('a', a.head, 40), /moved/);
  await assert.rejects(fork('a'), /already exists/);
  assert.equal((await read('a')).head, a2.head);
  assert.match(fs.readFileSync(file(child), 'utf8'), /radius=\{15\}/);
  assert.deepEqual(fs.readFileSync(file('history/commits.jsonl')), log);
  assert.deepEqual(fs.readdirSync(file('history/objects')), objects);
  assert.deepEqual(history.undoState(project), undo);
  const uploaded = scan(dir).entries.map((e) => e.rel);
  assert.ok(uploaded.includes('history/commits.jsonl'));
  assert.ok(!uploaded.some((rel) => rel.startsWith('history/branches/')));
});

test('two writers using the same expected head advance the branch just once', async () => {
  const { fork, read, edit, base } = await fixture();
  await fork('a');
  const results = await Promise.allSettled([edit('a', base, 12), edit('a', base, 13)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await read('a')).versions.length, 2);
});

test('a missing import or object never falls back to the open project', async () => {
  const missing = await fixture(true);
  fs.writeFileSync(missing.file(child), nested);
  await assert.rejects(missing.fork('a'), /Missing tracked TSX dependency/);
  await assert.rejects(missing.read('a'), /Unknown project branch/);
  const { file, project, base, fork, read, edit } = await fixture();
  await fork('a');
  const object = file('history/objects/' + history.get(project, base).tree[child]);
  fs.unlinkSync(object);
  await assert.rejects(read('a'), /Missing branch object/);
  await assert.rejects(edit('a', base, 12), /Missing branch object/);
  fs.writeFileSync(object, nested.replace('radius={30}', 'radius={33}'));
  await assert.rejects(read('a'), /Hash mismatch/);
  fs.writeFileSync(object, nested);
  assert.equal((await read('a')).head, base);
});

test('a damaged branch object blocks that version without hiding the base or advancing the head', async () => {
  const { file, base, fork, read, edit } = await fixture();
  await fork('a');
  const { head } = await edit('a', base, 11);
  const dir = file('history/branches/objects');
  fs.writeFileSync(path.join(dir, fs.readdirSync(dir)[0]!), nested);
  await assert.rejects(read('a'), /Hash mismatch/);
  await assert.rejects(edit('a', head, 15), /Hash mismatch/);
  const prior = await read('a', base);
  assert.equal(prior.head, head);
  assert.equal(prior.files[child], nested);
});

test('only full project commits and tracked TSX paths are accepted, with no symlink traversal', async () => {
  const { run, base, file, fork, read, edit } = await fixture();
  const other = await fixture();
  await assert.rejects(other.run('fork_branch', { branch: 'x', base }), /not found/);
  await assert.rejects(run('fork_branch', { branch: 'x', base: base.slice(0, -1) }), /full base commit/);
  await fork('a');
  for (const path of ['../moga.json', 'compositions/../components/other.tsx', 'compositions/..\\nested/layers.tsx', 'history/commits.jsonl']) {
    await assert.rejects(run('read_branch', { branch: 'a', path }), /tracked compositions/);
  }
  await assert.rejects(run('set_branch_attr', { branch: 'a', expected: base, path: child, element: 'bar', attr: 'id', value: '"bad"' }), /rename/);
  if (process.platform !== 'win32') {
    fs.symlinkSync(other.dir, file('history/branches/objects'));
    await assert.rejects(edit('a', base, 14), /symbolic link/);
  }
  assert.equal((await read('a')).head, base);
});

test('Studio adopts a nested change once, retaining every branch and undoing the choice as one edit', async () => {
  const { file, run, base, fork, read, edit, project, adopt } = await fixture();
  assert.deepEqual(await run('list_branches', {}), { branches: [] });
  for (const name of ['b', 'a', 'empty']) await fork(name);
  const a = await edit('a', base, 15);
  const b = await edit('b', base, 19);
  const b2 = await edit('b', b.head, 21);
  const list = () => run('list_branches', { composition: 'main' });
  const branches = {
    branches: [
      { ...a, paths: [child] },
      { ...b2, paths: [child] },
    ],
  };
  assert.deepEqual(await list(), branches);
  assert.equal((await run('list_branches', {})).branches.length, 3);
  assert.deepEqual(await run('list_branches', { composition: 'missing' }), { branches: [] });
  const unrelated = file('compositions/other.tsx');
  fs.writeFileSync(unrelated, nested);
  const snapshot = await run('snapshot', { name: 'unrelated' });
  assert.deepEqual(await adopt('b', b2.head), { branch: 'b', head: b2.head, paths: [child] });
  const chosen = history.head(project)!;
  assert.equal(chosen.author.kind, 'person');
  assert.equal(chosen.message, 'Use b');
  assert.equal(chosen.parent, snapshot.id);
  assert.deepEqual(
    chosen.changes.map((c) => c.path),
    [child],
  );
  assert.equal(fs.readFileSync(file(child), 'utf8'), (await read('b')).files[child]);
  assert.equal(fs.readFileSync(file(entry), 'utf8'), main);
  assert.equal(fs.readFileSync(unrelated, 'utf8'), nested);
  assert.deepEqual(await list(), branches);
  await assert.rejects(adopt('a', a.head), /changed since/);
  await run('undo', {});
  assert.equal(fs.readFileSync(file(child), 'utf8'), nested);
  assert.equal((await read('b')).head, b2.head);
  await adopt('a', a.head);
  assert.equal(fs.readFileSync(file(child), 'utf8'), (await read('a')).files[child]);
});

test('only Studio can adopt a current branch, with no other changes in the branch', async () => {
  const { run, base, fork, edit, file, ctx, adopt, project } = await fixture();
  await fork('a');
  await assert.rejects(adopt('a', base), /exactly one/);
  const a = await edit('a', base, 15);
  for (const origin of [
    { surface: 'mcp' },
    { surface: 'cli' },
    { surface: 'http', by: { chat: 'c', message: 'm' } },
    { surface: 'http', client: 'test' },
  ] as const) {
    await assert.rejects(registry.run('adopt_branch', { branch: 'a', expected: a.head, composition: 'main' }, { ...ctx, ...origin }), /person in Studio/);
  }
  await assert.rejects(adopt('a', base), /moved/);
  await assert.rejects(adopt('a', a.head.slice(0, -1)), /moved/);
  await assert.rejects(adopt('a', a.head, '../main'), /tracked compositions/);
  const more = await run('set_branch_attr', { branch: 'a', expected: a.head, path: entry, element: 'main', attr: 'fps', value: '{24}' });
  await assert.rejects(adopt('a', more.head), /exactly one/);
  assert.equal(history.head(project)!.id, base);
  assert.equal(fs.readFileSync(file(entry), 'utf8'), main);
  assert.equal(fs.readFileSync(file(child), 'utf8'), nested);
});

test('a modified dependency, unreviewed file, invalid TSX or symbolic link blocks the choice', async () => {
  const { run, base, fork, edit, file, adopt } = await fixture();
  await fork('a');
  const a = await edit('a', base, 15);
  await fork('parent');
  const parent = await run('set_branch_attr', { branch: 'parent', expected: base, path: entry, element: 'main', attr: 'fps', value: '{24}' });
  await assert.rejects(adopt('parent', parent.head, 'nested/layers'), /outside/);
  await fork('broken');
  const bad = await run('set_branch_attr', { branch: 'broken', expected: base, path: entry, element: 'main', attr: 'fps', value: '{0}' });
  await assert.rejects(adopt('broken', bad.head), /Cannot compile/);
  const dirty = nested.replace('radius={30}', 'radius={33}');
  fs.writeFileSync(file(child), dirty);
  await assert.rejects(adopt('parent', parent.head), /changed since/);
  await assert.rejects(adopt('a', a.head), /changed since/);
  assert.equal(fs.readFileSync(file(child), 'utf8'), dirty);
  assert.equal(fs.readFileSync(file(entry), 'utf8'), main);
  if (process.platform !== 'win32') {
    const other = await fixture();
    fs.unlinkSync(file(child));
    fs.symlinkSync(other.file(child), file(child));
    await assert.rejects(adopt('a', a.head), /symbolic link/);
    assert.equal(fs.readFileSync(other.file(child), 'utf8'), nested);
  }
});
