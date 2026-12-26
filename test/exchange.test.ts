// Moving work between projects: where a bundle goes, what other projects use, an older project's composition, and a
// project's taste.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject, jsonProject, REPO } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const source = createContext(filmProject());
const src = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, source);
const opened: { renderer: { close(): Promise<void> | void } }[] = [source];
after(() => Promise.all(opened.map((c) => c.renderer.close())));

// what a copy brings and leaves is in test/tsx-exchange.test.ts; here: where a bundle goes, and who uses what
test('a bundle with no folder given goes to out/exports, and exporting again replaces it', async () => {
  const a = await src('export_item', { kind: 'composition', name: 'teaser' });
  assert.equal(a.bundle, path.join(source.outDir, 'exports', 'teaser.moga'));
  fs.writeFileSync(path.join(a.bundle, 'stale.txt'), 'from before');
  const b = await src('export_item', { kind: 'composition', name: 'teaser' });
  assert.equal(b.bundle, a.bundle);
  assert.ok(fs.existsSync(path.join(b.bundle, 'compositions/teaser.tsx')));
  assert.ok(!fs.existsSync(path.join(b.bundle, 'stale.txt')));
  // a folder the person named is never written over
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  await src('export_item', { kind: 'composition', name: 'teaser', to });
  await assert.rejects(src('export_item', { kind: 'composition', name: 'teaser', to }), /exists already/);
});

test('a zipped bundle is one file, which comes in by its path or as bytes dropped on the library', async () => {
  const a = await src('export_item', { kind: 'composition', name: 'teaser', zip: true });
  assert.equal(a.bundle, path.join(source.outDir, 'exports', 'teaser.moga.zip'));
  assert.equal(a.bytes, fs.statSync(a.bundle).size);
  await src('export_item', { kind: 'composition', name: 'teaser', zip: true });
  const data = fs.readFileSync(a.bundle).toString('base64');
  for (const [op, input] of [
    ['import_item', { bundle: a.bundle }],
    ['import_file', { name: 'teaser.moga.zip', data }],
  ] as const) {
    const dst = createContext((await src('new_project', { name: op })).dir);
    opened.push(dst);
    const r: any = await registry.run(op, input, dst);
    assert.equal(r.name, 'teaser');
    if (op === 'import_file') assert.deepEqual(r, { kind: 'composition', name: 'teaser', path: 'compositions/teaser.tsx' });
    assert.ok(fs.existsSync(path.join(dst.project.dir, 'compositions/teaser.tsx')));
  }
});

test('the library shows every project, and what of this one the others have copies of', async () => {
  const a = await src('open_project', { dir: source.project.dir });
  await src('new_composition', { name: 'unused' });
  const dst = createContext((await src('new_project', { name: '第二个片子' })).dir);
  opened.push(dst);
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, dst);
  for (const name of ['teaser', 'teaser-2']) assert.equal((await run('import_item', { project: a.id, kind: 'composition', name: 'teaser' })).name, name);
  const all = await run('browse', { scope: 'all', kind: ['composition'] });
  assert.ok(all.items.some((x: any) => x.name === 'unused' && x.project?.id === a.id));
  assert.ok(all.items.some((x: any) => x.name === 'teaser' && x.from?.project === a.id && !x.project));
  const shared = await src('browse', { scope: 'shared' });
  const t = shared.items.find((x: any) => x.kind === 'composition' && x.name === 'teaser');
  assert.ok(['teaser', 'teaser-2'].every((as) => t.usedBy.some((u: any) => u.as === as)));
  assert.ok(shared.items.every((x: any) => x.usedBy?.length));
  await assert.rejects(run('import_item', { kind: 'composition', name: 'teaser' }), /give project/);
});

test('a composition still in JSON is copied as TSX', async () => {
  const old = createContext(jsonProject());
  const dst = createContext((await src('new_project', { name: '从旧工程来' })).dir);
  opened.push(old, dst);
  const from = (await registry.run('open_project', { dir: old.project.dir }, old)) as { id: string };
  const r: any = await registry.run('import_item', { project: from.id, kind: 'composition', name: 'teaser-slash' }, dst);
  assert.equal(r.name, 'teaser-slash');
  assert.ok(fs.existsSync(path.join(dst.project.dir, 'compositions/teaser-slash.tsx')));
  assert.deepEqual(dst.project.list('compositions'), []);
});

test('a taste travels: whole into a project without one, and only what is missing into one that has its own', async () => {
  fs.copyFileSync(path.join(REPO, 'examples/tobs/TASTE.md'), path.join(source.project.dir, 'TASTE.md'));
  // a rule learned from feedback, with the cases it came from
  const rule = {
    id: 'big-headlines',
    feature: 'text.size',
    min: 64,
    severity: 'warn',
    cases: [
      { id: 'c1', verdict: 'bad', value: 40 },
      { id: 'c2', verdict: 'good', value: 96 },
    ],
  };
  await src('accept_rule', { rule });
  // and a rule file people wrote beside TASTE.md
  fs.mkdirSync(path.join(source.project.dir, 'rules'), { recursive: true });
  fs.writeFileSync(path.join(source.project.dir, 'rules/voice.md'), '# Voice\n\nSecond person, one claim per scene.\n');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-taste-'));
  const e = await src('export_item', { kind: 'taste', to: out });
  assert.equal(path.basename(e.bundle), 'taste.moga');
  assert.ok(e.rules.includes('big-headlines'));
  assert.ok(e.presets.includes('type-on'));
  assert.deepEqual(e.docs, ['voice.md']);

  // a project with no taste of its own takes it whole
  const fresh = createContext((await src('new_project', { name: '没有品味的' })).dir);
  opened.push(fresh);
  const a: any = await registry.run('import_item', { bundle: e.bundle }, fresh);
  assert.equal(a.created, true);
  assert.deepEqual(a.docs, ['voice.md']);
  assert.ok(fs.readFileSync(path.join(fresh.project.dir, 'rules/voice.md'), 'utf8').includes('one claim per scene'));
  assert.equal(fs.readFileSync(path.join(fresh.project.dir, 'TASTE.md'), 'utf8'), fs.readFileSync(path.join(source.project.dir, 'TASTE.md'), 'utf8'));

  // a project with its own taste keeps what it says and gains what it lacks
  const own = createContext((await src('new_project', { name: '有自己品味的' })).dir);
  opened.push(own);
  fs.writeFileSync(
    path.join(own.project.dir, 'TASTE.md'),
    '---\nextends: m3-expressive\nseed: forest-green\nmotion:\n  presets:\n    caret:\n      role: progress\n      steps:\n        - { prop: opacity, from: 0, to: 1, dur: 0.5 }\n---\nOur own words.\n',
  );
  fs.mkdirSync(path.join(own.project.dir, 'rules'), { recursive: true });
  fs.writeFileSync(path.join(own.project.dir, 'rules/voice.md'), '# Our voice\n');
  const b: any = await registry.run('import_item', { bundle: e.bundle, kind: 'taste' }, own);
  assert.deepEqual(b.docs, []);
  assert.equal(fs.readFileSync(path.join(own.project.dir, 'rules/voice.md'), 'utf8'), '# Our voice\n');
  assert.ok(b.warnings.some((w: string) => w.includes('rules/voice.md')));
  assert.equal(b.created, false);
  assert.ok(b.rules.includes('big-headlines'));
  assert.ok(b.presets.includes('type-on'));
  assert.ok(!b.presets.includes('caret'));
  assert.ok(b.warnings.some((w: string) => w.includes('caret')));
  assert.ok(b.warnings.some((w: string) => w.includes('seed')));
  const t: any = await registry.run('taste', {}, own);
  assert.equal(t.seed, 'forest-green');
  assert.ok(t.rules.some((r: { id: string; cases?: unknown[] }) => r.id === 'big-headlines' && r.cases?.length === 2));
  assert.equal(own.project.taste().motion.caret.steps[0].prop, 'opacity');
  assert.ok(t.motion['type-on']);
  assert.deepEqual(t.diagnostics, []);
  const text = fs.readFileSync(path.join(own.project.dir, 'TASTE.md'), 'utf8');
  assert.ok(text.includes('Our own words.'));
  assert.ok(text.includes('## 来自「Film」的品味'));
  // importing again adds nothing twice
  const c: any = await registry.run('import_item', { bundle: e.bundle }, own);
  assert.deepEqual([c.rules, c.presets], [[], []]);
  assert.equal(fs.readFileSync(path.join(own.project.dir, 'TASTE.md'), 'utf8').split('## 来自「Film」的品味').length, 2);
  // straight from the other project on this computer, too
  const d: any = await registry.run('import_item', { project: (await src('open_project', { dir: source.project.dir })).id, kind: 'taste' }, fresh);
  assert.deepEqual(d.rules, []);
});
