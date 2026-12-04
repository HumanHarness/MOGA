// Projects: the list a person works from, kept in the MOGA home, so several can be open at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('open and make projects; the last opened comes first; a moved folder is marked missing', async () => {
  const a = await run('open_project', { dir: ctx.project.dir });
  const b = await run('new_project', { name: '第二个片子' });
  assert.ok(fs.existsSync(path.join(b.dir, 'moga.json')));
  assert.equal(b.composition, 'main');
  let all = await run('list_projects', {});
  assert.deepEqual(
    all.map((p: any) => p.id),
    [b.id, a.id],
  );
  // the id is the folder's: opening it again keeps the id and moves it to the front
  assert.equal((await run('open_project', { dir: ctx.project.dir })).id, a.id);
  assert.equal((await run('list_projects', {}))[0].id, a.id);
  fs.rmSync(b.dir, { recursive: true });
  all = await run('list_projects', {});
  assert.equal(all.find((p: any) => p.id === b.id).missing, true);
  await assert.rejects(run('open_project', { dir: os.tmpdir() }), /not a MOGA project/);
});

test('one server serves every project at /p/<id>/, each with its own operations and stage', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const other = createContext(tmpProject());
  fs.writeFileSync(path.join(other.project.dir, 'moga.json'), JSON.stringify({ name: '另一个工程' }));
  const e = await run('open_project', { dir: other.project.dir });
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: createContext(other.project.dir) });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const main = await fetch(`${base}/api/ops/info`, { method: 'POST' }).then((r) => r.json());
    const p = await fetch(`${base}/p/${e.id}/api/ops/info`, { method: 'POST' }).then((r) => r.json());
    assert.notEqual(main.result.name, '另一个工程');
    assert.equal(p.result.name, '另一个工程');
    const stage = await fetch(`${base}/p/${e.id}/api/stage?composition=teaser`).then((r) => r.json());
    assert.ok(stage.doc.elements.length);
    // a composition the project lacks is an answer (404), which the compare tells apart from a failure to load
    assert.equal((await fetch(`${base}/p/${e.id}/api/stage?composition=nope`)).status, 404);
    assert.equal((await fetch(`${base}/p/${e.id}/runtime/stage.html`)).status, 200);
    // a render named in Chinese, with a space, downloads by its name (not the app's index.html)
    fs.mkdirSync(ctx.outDir, { recursive: true });
    fs.writeFileSync(path.join(ctx.outDir, '样例 工程.moga'), 'zip');
    assert.equal(await fetch(`${base}/files/${encodeURIComponent('样例 工程.moga')}`).then((r) => r.text()), 'zip');
  } finally {
    srv.close();
  }
});

test('an indexed folder lists the projects in it; exporting puts a copy there for another computer', async () => {
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-shared-'));
  assert.deepEqual(await run('indexed_folders', {}), []);
  await assert.rejects(run('export_project', {}), /add a folder to index/);
  assert.deepEqual(await run('index_folder', { dir: shared }), [shared]);
  // a project someone put there (on another computer) is listed without opening it
  const other = path.join(shared, '团队', '秋季片子');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'moga.json'), JSON.stringify({ name: '秋季片子' }));
  let all = await run('list_projects', {});
  const found = all.find((p: any) => p.dir === other);
  assert.equal(found?.found, shared);
  assert.equal(found?.name, '秋季片子');
  // this project, exported: a copy in the indexed folder, without out/
  fs.mkdirSync(path.join(ctx.project.dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'out', 'big.mp4'), 'x');
  const e = await run('export_project', {});
  assert.equal(path.dirname(e.dir), shared);
  assert.ok(fs.existsSync(path.join(e.dir, 'moga.json')));
  assert.ok(!fs.existsSync(path.join(e.dir, 'out')));
  all = await run('list_projects', {});
  assert.ok(all.some((p: any) => p.id === e.id && p.found === shared));
  await assert.rejects(run('export_project', {}), /exists already/);
  assert.deepEqual(await run('index_folder', { dir: shared, remove: true }), []);
  assert.ok(!(await run('list_projects', {})).some((p: any) => p.dir === other));
});

test('a new project holds its main composition, empty, titled in its language, made as a change in its history', async () => {
  const zh = await run('new_project', { name: '主合成项目', lang: 'zh-CN' });
  const doc = JSON.parse(fs.readFileSync(path.join(zh.dir, 'compositions', 'main.json'), 'utf8'));
  assert.deepEqual(doc.meta, { title: '主合成', width: 1920, height: 1080, fps: 30, duration: 10, theme: 'light', background: 'transparent' });
  assert.deepEqual(doc.elements, []);
  assert.deepEqual(fs.readdirSync(path.join(zh.dir, 'compositions')), ['main.json']);
  const there = createContext(zh.dir);
  const log = (await registry.run('history', {}, there)) as { op: string; message: string }[];
  assert.equal(log[0].op, 'new_composition');
  assert.equal(log[0].message, '新项目的主合成');
  const en = await run('new_project', { name: 'Main project' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(en.dir, 'compositions', 'main.json'), 'utf8')).meta.title, 'Main');
  // a sample and a packed project come as they are
  const s = await run('new_project', { name: '样例不变', sample: true, lang: 'zh' });
  assert.ok(!fs.existsSync(path.join(s.dir, 'compositions', 'main.json')));
  assert.equal(s.composition, undefined);
});

test('the sample project is copied, never opened in place, and a second ask opens the same copy', async () => {
  const a = await run('new_project', { name: 'MOGA 样例工程', sample: true });
  assert.notEqual(path.resolve(a.dir), path.resolve('examples/sample'));
  assert.ok(fs.existsSync(path.join(a.dir, 'compositions', 'promo.json')));
  assert.ok(fs.existsSync(path.join(a.dir, 'media', 'postcard.webp')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir, 'moga.json'), 'utf8')).name, 'MOGA 样例工程');
  // the copy is the person's: a change there stays there
  fs.writeFileSync(path.join(a.dir, 'compositions', 'promo.json'), '{}');
  const b = await run('new_project', { name: 'MOGA 样例工程', sample: true });
  assert.equal(b.id, a.id);
  assert.notEqual(fs.readFileSync('examples/sample/compositions/promo.json', 'utf8'), '{}');
});

test('the sample comes in the language asked for: Chinese for zh, English otherwise', async () => {
  const en = await run('new_project', { name: 'MOGA sample project', sample: true, lang: 'en-US' });
  assert.ok(fs.existsSync(path.join(en.dir, 'compositions', 'moga-promo.json')));
  assert.ok(!fs.existsSync(path.join(en.dir, 'compositions', 'promo.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(en.dir, 'moga.json'), 'utf8')).lang, 'en');
  const zh = await run('new_project', { name: 'MOGA 樣例專案', sample: true, lang: 'zh-Hant' });
  assert.ok(fs.existsSync(path.join(zh.dir, 'compositions', 'promo.json')));
});

test('a project packed as one .moga file opens as a new project, the same either way between desktop and web', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'out', 'big.mp4'), 'x');
  const packed = await run('pack_project', {});
  assert.ok(packed.file.endsWith('.moga') && fs.existsSync(packed.file) && packed.bytes > 0);
  const data = fs.readFileSync(packed.file).toString('base64');
  const a = await run('open_pack', { data });
  const b = await run('open_pack', { path: packed.file });
  assert.notEqual(a.dir, b.dir);
  assert.ok(b.dir.endsWith('-2'));
  for (const f of fs.readdirSync(path.join(ctx.project.dir, 'compositions')))
    assert.deepEqual(fs.readFileSync(path.join(a.dir, 'compositions', f)), fs.readFileSync(path.join(ctx.project.dir, 'compositions', f)));
  assert.ok(!fs.existsSync(path.join(a.dir, 'out')));
  assert.ok((await run('list_projects', {})).some((p: any) => p.id === a.id));
  await assert.rejects(run('open_pack', { data: Buffer.from('not a zip').toString('base64') }));
});

test('reveal shows a file that is there and refuses one that is not', async () => {
  fs.mkdirSync(ctx.outDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.outDir, '样例 测试.mp4'), 'x');
  // the file manager may be missing here: spawning it never fails the operation
  assert.equal((await run('reveal', { path: 'out/样例 测试.mp4' })).path, path.join(ctx.outDir, '样例 测试.mp4'));
  await assert.rejects(run('reveal', { path: 'out/nope.mp4' }), /no such file/);
});
