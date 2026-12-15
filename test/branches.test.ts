import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { checkBranchSnapshot, materializeBranches } from '../ops/branch-migrate.ts';
import { packSource } from '../ops/source-packages.ts';
import { tsxPreview } from '../ops/engine-preview.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsxSources } from '../ops/tsx-compile.ts';
import { branchSource } from '../ops/registry/branch-store.ts';
import { atomicWrites } from '../ops/write-atomic.ts';
import { formatFile, parseFile } from '../core/sync-patch.ts';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { manifestOf, scan } from '../ops/cloud.ts';
import * as history from '../ops/history.ts';
import { REPO } from './helpers.ts';

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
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
  assert.equal(fs.readdirSync(file('.branches/objects')).length, 3, 'shared project settings and two TSX files');
  const a = await edit('a', base, 10);
  const b = await edit('b', base, 20);
  assert.notEqual(a.head, b.head);
  const a2 = await edit('a', a.head, 20);
  assert.notEqual(a2.head, b.head);
  assert.equal(fs.readdirSync(file('.branches/objects')).length, 5, 'same bytes stored only once');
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
  assert.equal(uploaded.filter((rel) => rel.startsWith('.branches/')).length, 10);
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
  const object = file('.branches/objects/' + history.get(project, base).tree[child] + '.txt');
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
  const edited = (await read('a')).files[child];
  fs.writeFileSync(file('.branches/objects/' + digest(edited) + '.txt'), nested);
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
    fs.renameSync(file('.branches/objects'), file('saved'));
    fs.symlinkSync(other.dir, file('.branches/objects'));
    await assert.rejects(edit('a', base, 14), /symbolic link/);
    fs.unlinkSync(file('.branches/objects'));
    fs.renameSync(file('saved'), file('.branches/objects'));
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

type Fixture = Awaited<ReturnType<typeof fixture>>;
const exchange = (from: Fixture, to: Fixture) => fs.cpSync(from.file('.branches'), to.file('.branches'), { recursive: true, force: false });

test('a fresh copy can resolve the pinned sources and adopt after live sync canonicalizes the working files', async () => {
  const a = await fixture();
  fs.writeFileSync(a.file('TASTE.md'), 'not part of a branch');
  const base = (await a.run('snapshot', { name: 'with taste' })).id;
  await a.run('fork_branch', { branch: 'warm', base });
  const { head } = await a.edit('warm', base, 12);
  const b = await fixture();
  exchange(a, b);
  assert.throws(() => history.get(b.project, base), /not found/);
  assert.ok(!fs.existsSync(b.file('.branches/objects/' + digest('not part of a branch') + '.txt')));
  fs.writeFileSync(b.file('moga.json'), '{"name":"Different"}');
  const read = branchSource(b.project, 'warm', head, entry);
  assert.equal(read('moga.json'), '{"name":"Test"}');
  assert.match(read(child), /radius=\{12\}/);
  await assert.rejects(b.adopt('warm', head), /changed since/);
  for (const rel of ['moga.json', entry, child]) {
    const text = fs.readFileSync(a.file(rel), 'utf8');
    fs.writeFileSync(b.file(rel), formatFile(rel, parseFile(rel, text)));
  }
  await b.adopt('warm', head);
  assert.equal(fs.readFileSync(b.file(child), 'utf8'), read(child));
});

test('concurrent edits retain both original pins and distinct stable names for further edits', async () => {
  const a = await fixture();
  const b = await fixture();
  await a.fork('warm');
  exchange(a, b);
  const left = await a.edit('warm', a.base, 18);
  const right = await b.edit('warm', a.base, 26);
  exchange(a, b);
  exchange(b, a);
  const list = async (f: Fixture): Promise<{ branch: string; head: string }[]> => (await f.run('list_branches', { composition: 'main' })).branches;
  const branches = await list(a);
  assert.equal(branches.length, 2);
  assert.deepEqual(branches, await list(b));
  assert.notEqual(branches[0]!.branch, branches[1]!.branch);
  assert.match((await a.read('warm', right.head)).files[child], /radius=\{26\}/);
  assert.match((await b.read('warm', left.head)).files[child], /radius=\{18\}/);
  const duplicate = branches.find((item) => item.branch !== 'warm')!;
  await assert.rejects(b.adopt('warm', duplicate.head), /moved/);
  await assert.rejects(a.edit('warm', duplicate.head, 20), /moved/);
  const next = await b.edit(duplicate.branch, duplicate.head, 32);
  exchange(b, a);
  assert.equal((await a.read(duplicate.branch)).head, next.head);
  assert.equal((await a.read('warm', duplicate.head)).version, duplicate.head);
  await assert.rejects(a.adopt(duplicate.branch, duplicate.head), /moved/);
  const other = branches.find((item) => item.branch === 'warm')!;
  await assert.rejects(a.read(duplicate.branch, other.head), /does not retain/);
  const secondLeft = await a.edit(duplicate.branch, next.head, 36);
  const secondRight = await b.edit(duplicate.branch, next.head, 39);
  exchange(a, b);
  exchange(b, a);
  assert.deepEqual(await list(a), await list(b));
  assert.equal((await list(b)).length, 3);
  assert.match((await b.read(duplicate.branch, secondLeft.head)).files[child], /radius=\{36\}/);
  assert.match((await a.read(duplicate.branch, secondRight.head)).files[child], /radius=\{39\}/);
});

test('independent projects reusing a branch name retain both base pins', async () => {
  const a = await fixture();
  const b = await fixture();
  await a.fork('A');
  await b.fork('A');
  exchange(a, b);
  exchange(b, a);
  const list = await a.run('list_branches', {});
  assert.deepEqual(list, await b.run('list_branches', {}));
  assert.equal(list.branches.length, 2);
  for (const base of [a.base, b.base]) assert.equal((await b.read('A', base)).base, base);
});

test('legacy reads stay read-only, migration can resume and publishes each immutable record only once', async () => {
  const a = await fixture();
  const branch = 'legacy';
  const edited = nested.replace('radius={30}', 'radius={23}');
  const edit = { path: child, hash: digest(edited) };
  const head = digest(JSON.stringify([a.base, child, edit.hash]));
  fs.mkdirSync(a.file('history/branches/objects'), { recursive: true });
  const old = a.file('history/branches/' + digest(branch) + '.json');
  fs.writeFileSync(old, JSON.stringify({ branch, base: a.base, edits: [edit] }));
  const object = a.file('history/branches/objects/' + edit.hash);
  fs.writeFileSync(object, edited);
  assert.equal((await a.read(branch)).head, head);
  assert.ok(!fs.existsSync(a.file('.branches')));
  fs.unlinkSync(object);
  assert.throws(() => materializeBranches(a.dir), /Missing branch object/);
  assert.ok(!fs.existsSync(a.file('.branches/records')));
  fs.writeFileSync(object, edited);
  assert.equal((await a.read(branch, head)).files[child], edited);
  const writes: string[] = [];
  const listener = (file: string) => writes.push(path.relative(a.dir, file).split(path.sep).join('/'));
  atomicWrites.add(listener);
  try {
    materializeBranches(a.dir);
    materializeBranches(a.dir);
  } finally {
    atomicWrites.delete(listener);
  }
  assert.equal(writes.length, 3);
  assert.match(writes[0]!, /^\.branches\/objects\/[a-f0-9]{64}\.txt$/);
  for (const path of writes.slice(1)) assert.match(path, /^\.branches\/records\/[a-f0-9]{64}\.json$/);
  const b = await fixture();
  exchange(a, b);
  assert.deepEqual(await b.read(branch, head), await a.read(branch, head));
  const next = await b.edit(branch, head, 24);
  assert.deepEqual((await b.read(branch)).versions, [a.base, head, next.head]);
});

test('a damaged record, missing parent or untracked path fails closed', async () => {
  const a = await fixture();
  await a.fork('A');
  const folder = a.file('.branches/records');
  const original = fs.readdirSync(folder)[0]!;
  const text = fs.readFileSync(path.join(folder, original), 'utf8');
  fs.writeFileSync(path.join(folder, original), text + ' ');
  await assert.rejects(a.read('A'), /Hash mismatch/);
  fs.writeFileSync(path.join(folder, original), text);
  const step = { parent: digest(text), path: 'compositions/../moga.json', hash: digest(main) };
  const record = JSON.stringify(step);
  const file = path.join(folder, digest(record) + '.json');
  fs.writeFileSync(file, record);
  await assert.rejects(a.read('A'), /Invalid branch composition/);
  fs.unlinkSync(file);
  await a.edit('A', a.base, 15);
  fs.unlinkSync(path.join(folder, original));
  await assert.rejects(a.read('A'), /Missing project branch parent/);
});

const sourcePath = 'packages/@moga/callouts/arrow-note.tsx';
const imported = `import Arrow from '@moga/callouts/arrow-note.tsx';
export default (
  <Composition id="main" width={1920} height={1080} fps={30} duration={4}>
    <Arrow id="note" text="Hello" />
  </Composition>
);
`;

async function packageFixture() {
  const f = await fixture();
  const pkg = packSource(path.join(REPO, 'engine/library/callouts'), {
    name: '@moga/callouts',
    version: '2.0.0',
    title: 'Callouts',
    description: 'Notes that point.',
  });
  await f.run('import_package', { data: Buffer.from(pkg.bytes).toString('base64') });
  fs.writeFileSync(f.file(entry), imported);
  const { id: base } = await f.run('snapshot', { name: 'with callouts' });
  const source = fs.readFileSync(f.file(sourcePath), 'utf8');
  const fork = (branch: string) => f.run('fork_branch', { branch, base });
  const editCard = (branch: string, n: number) =>
    f.run('set_branch_attr', { branch, expected: base, path: entry, element: 'note', attr: 'text', value: JSON.stringify('Version ' + n) });
  return { ...f, source, base, fork, editCard };
}

test('a saved four-way comparison keeps its source package after edits and on a copy with no history or package', async () => {
  const a = await packageFixture();
  const compare = [];
  for (const branch of ['A', 'B', 'C', 'D']) {
    await a.fork(branch);
    const { head } = await a.editCard(branch, compare.length);
    compare.push({ branch, version: head, composition: 'main' });
  }
  const saved = { compare, t: 1.5 };
  await a.run('show_in_studio', saved);
  const b = await fixture();
  exchange(a, b);
  assert.throws(() => history.get(b.project, a.base), /not found/);
  assert.ok(!fs.existsSync(b.file(sourcePath)));
  fs.writeFileSync(a.file(sourcePath), a.source + '\n// later\n');
  for (const f of [a, b]) {
    await f.run('show_in_studio', saved);
    for (const [i, pin] of compare.entries()) {
      const { files } = await f.read(pin.branch, pin.version);
      assert.equal(files[sourcePath], a.source);
      assert.deepEqual(Object.keys(JSON.parse(files['moga.json'])), ['packages']);
      assert.deepEqual(Object.keys(JSON.parse(files['moga.json']).packages['@moga/callouts']).sort(), ['hash', 'name', 'version']);
      assert.ok((await compileTsxSources(entry, files)).composition);
      assert.match(files[entry], new RegExp('Version ' + i));
      const preview = tsxPreview(f.dir, entry, parseTsx, null, branchSource(f.project, pin.branch, pin.version, entry));
      assert.ok('files' in preview);
      assert.equal(preview.files[f.file(sourcePath).split(path.sep).join('/')], a.source);
      const result = await compileTsxSources(preview.entry, preview.files);
      assert.ok(result.composition, JSON.stringify(result.diagnostics));
    }
  }
  const head = compare[0]!.version;
  await assert.rejects(a.adopt('A', head), /changed since/);
  assert.equal(fs.readFileSync(a.file(entry), 'utf8'), imported);
  fs.writeFileSync(a.file(sourcePath), a.source);
  await a.adopt('A', head);
  assert.match(fs.readFileSync(a.file(entry), 'utf8'), /Version 0/);
  const object = a.file('.branches/objects/' + digest(a.source) + '.txt');
  fs.writeFileSync(object, 'changed');
  await assert.rejects(a.read('A', head), /Hash mismatch/);
  fs.unlinkSync(object);
  await assert.rejects(a.read('A', head), /Missing branch object/);
  assert.throws(() => checkBranchSnapshot(a.dir, manifestOf(a.dir, 'Test').manifest.files), /Missing branch dependency/);
});

test('only exact packages proven by the base settings can enter a project branch', async () => {
  const f = await packageFixture();
  fs.writeFileSync(f.file(sourcePath), f.source + '\n');
  await assert.rejects(f.fork('modified'), /package version/i);
  fs.writeFileSync(f.file(sourcePath), f.source);
  fs.writeFileSync(f.file('moga.json'), '{}');
  const { id: unlisted } = await f.run('snapshot', { name: 'no longer installed' });
  await assert.rejects(f.run('fork_branch', { branch: 'unlisted', base: unlisted }), /package.*not found/i);
  await f.fork('historical');
  assert.equal((await f.read('historical')).files[sourcePath], f.source);
  if (process.platform !== 'win32') {
    fs.renameSync(f.file('packages'), f.file('saved'));
    fs.symlinkSync(f.file('saved'), f.file('packages'));
    await assert.rejects(f.fork('link'), /symbolic link/);
  }
});

test('a package can import its own nested TSX, without retaining unrelated bytes or walking into another folder', async () => {
  const f = await fixture();
  const folder = fs.mkdtempSync(path.join(root, 'pack-'));
  fs.mkdirSync(path.join(folder, 'inner'));
  const inner = 'export default () => (<Rect id="r" w={100} h={40} fill="#6b4f8a" />);';
  const unused = 'export default () => (<Rect id="unused" w={40} h={60} fill="#111111" />);';
  fs.writeFileSync(path.join(folder, 'inner/plate.tsx'), inner);
  fs.writeFileSync(path.join(folder, 'unused.tsx'), unused);
  fs.writeFileSync(path.join(folder, 'fonts.css'), '/* Preserved by hash */');
  const install = async (spec: string) => {
    const card = `import Plate from '${spec}';\nexport default () => (<Plate id="plate" />);\n`;
    fs.writeFileSync(path.join(folder, 'card.tsx'), card);
    const pkg = packSource(folder, { name: '@acme/tiles', version: '1.0.0', title: 'Tiles', description: 'Cards' });
    await f.run('import_package', { data: Buffer.from(pkg.bytes).toString('base64'), replace: true });
    return (await f.run('snapshot', { name: 'tiles' })).id;
  };
  fs.writeFileSync(f.file(entry), imported.replace('@moga/callouts/arrow-note.tsx', '@acme/tiles/card.tsx').replace(' text="Hello"', ''));
  const base = await install('./inner/plate.tsx');
  await f.run('fork_branch', { branch: 'nested', base });
  assert.equal((await f.read('nested')).files['packages/@acme/tiles/inner/plate.tsx'], inner);
  assert.ok(!fs.existsSync(f.file('.branches/objects/' + digest(unused) + '.txt')));
  fs.writeFileSync(f.file('packages/@acme/tiles/fonts.css'), 'changed');
  await assert.rejects(f.run('fork_branch', { branch: 'invalid', base }), /package version/i);
  const bad = await install('../../../compositions/nested/layers.tsx');
  await assert.rejects(f.run('fork_branch', { branch: 'unsafe', base: bad }), /package boundary/);
  assert.equal((await f.read('nested')).files['packages/@acme/tiles/inner/plate.tsx'], inner);

  // Rehashing the record and the altered object together does not prove membership in the original package.
  const records = f.file('.branches/records');
  const file = path.join(records, fs.readdirSync(records)[0]!);
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  record.packages['@acme/tiles'].hashes['inner/plate.tsx'] = digest(unused);
  const forged = JSON.stringify(record);
  fs.unlinkSync(file);
  fs.writeFileSync(path.join(records, digest(forged) + '.json'), forged);
  fs.writeFileSync(f.file('.branches/objects/' + digest(unused) + '.txt'), unused);
  await assert.rejects(f.read('nested'), /Invalid retained package version/);
});
