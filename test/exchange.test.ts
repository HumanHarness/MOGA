// Moving work between projects: copying a composition with its assets, keeping this project's own assets, knowing
// what came from where and who uses what, and bundles on disk.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const source = createContext(tmpProject());
const src = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, source);
const opened: { renderer: { close(): Promise<void> | void } }[] = [source];
after(() => Promise.all(opened.map((c) => c.renderer.close())));

test('a composition copied from another project brings its assets, says where it came from, and stays its own', async () => {
  const a = await src('open_project', { dir: source.project.dir });
  const b = await src('new_project', { name: '第二个片子' });
  const dst = createContext(b.dir);
  opened.push(dst);
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, dst);

  // an asset of the same name that differs here stays as it is; the copy gets its own
  dst.project.put('assets', 'title', { type: 'text', props: { text: '我们自己的标题' } });
  const r = await run('import_item', { project: a.id, kind: 'composition', name: 'teaser' });
  assert.equal(r.name, 'teaser');
  assert.equal(r.from.project, a.id);
  assert.ok(r.assets.copied.includes('botCard'));
  assert.deepEqual(
    r.assets.renamed.find((x: string[]) => x[0] === 'title'),
    ['title', 'title-2'],
  );
  assert.equal(dst.project.get('assets', 'title').props?.text, '我们自己的标题');
  const doc = dst.project.get('compositions', 'teaser');
  assert.equal(doc.meta?.from?.project, a.id);
  assert.ok(doc.scenes!.some((s) => (s.layers ?? []).some((l) => l.use === 'title-2')));
  assert.ok(!doc.scenes!.some((s) => (s.layers ?? []).some((l) => l.use === 'title')));
  assert.deepEqual(await run('list_notes', { composition: 'teaser' }), []);
  // it compiles and checks here
  assert.equal((await run('lint', { composition: 'teaser', render: false })).errors, 0);

  // editing the copy leaves the original alone
  await run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 240 } });
  assert.notEqual(
    source.project
      .get('compositions', 'teaser')
      .scenes!.find((s) => s.id === 'endcard')!
      .layers!.find((l) => l.id === 'logo')!.props?.fontSize,
    240,
  );

  // the person asks to change the original too: it is written back there as a version of that project's own,
  // with the original's asset names and its own notes
  const notes = await src('list_notes', { composition: 'teaser' });
  const back = await run('update_original', { kind: 'composition', name: 'teaser' });
  assert.equal(back.project, a.id);
  const orig = source.project.get('compositions', 'teaser');
  assert.equal(orig.scenes!.find((s) => s.id === 'endcard')!.layers!.find((l) => l.id === 'logo')!.props?.fontSize, 240);
  assert.ok(orig.scenes!.some((s) => (s.layers ?? []).some((l) => l.use === 'title')));
  assert.ok(!orig.scenes!.some((s) => (s.layers ?? []).some((l) => l.use === 'title-2')));
  assert.equal(orig.meta?.from, undefined);
  assert.deepEqual(await src('list_notes', { composition: 'teaser' }), notes);
  const h = await src('history', {});
  assert.match(h[0].message, /改了原件/);
  assert.equal(dst.project.get('compositions', 'teaser').meta?.from?.version, back.version);

  // importing it again makes a second copy, never overwrites
  assert.equal((await run('import_item', { project: a.id, kind: 'composition', name: 'teaser' })).name, 'teaser-2');

  // the library: everything from every project, and what of the first project the second one uses
  const all = await run('browse', { scope: 'all', kind: ['composition'] });
  assert.ok(all.items.some((x: any) => x.name === 'teaser-slash' && x.project?.id === a.id));
  assert.ok(all.items.some((x: any) => x.name === 'teaser' && x.from?.project === a.id && !x.project));
  const shared = await src('browse', { scope: 'shared' });
  const t = shared.items.find((x: any) => x.kind === 'composition' && x.name === 'teaser');
  assert.deepEqual(t.usedBy.map((u: any) => u.as).sort(), ['teaser', 'teaser-2']);
  assert.ok(shared.items.every((x: any) => x.usedBy?.length));
  await assert.rejects(run('import_item', { kind: 'composition', name: 'teaser' }), /give project/);
});

test('a bundle carries a composition with what it needs to another project', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  const e = await src('export_item', { kind: 'composition', name: 'teaser-slash', to: out });
  assert.ok(fs.existsSync(path.join(e.bundle, 'compositions/teaser-slash.json')));
  assert.ok(fs.existsSync(path.join(e.bundle, 'assets/title.json')));
  const dst = createContext((await src('new_project', { name: '第三个' })).dir);
  opened.push(dst);
  const r: any = await registry.run('import_item', { bundle: e.bundle, kind: 'composition', name: 'teaser-slash' }, dst);
  assert.equal(r.name, 'teaser-slash');
  assert.equal(r.from.name, 'teaser-slash');
  assert.ok(dst.project.list('assets').includes('title'));
  await assert.rejects(registry.run('export_item', { kind: 'composition', name: 'teaser-slash', to: out }, source), /exists already/);
});
