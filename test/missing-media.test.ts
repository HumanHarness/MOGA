// Missing files and relinking them (ops/media-missing.ts): a file an element shows that is gone from where it was is
// listed with where it is used and flagged by lint; relinked to another file it keeps its id, so every element shows the
// new file with no document changed, and the other missing files in the folder it came from come back with it.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { createHandler, listen, withProjects } from '../server/http.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { recent } from '../core/log.ts';
import { head } from '../ops/history.ts';
import { setUpload } from '../ops/media-ids.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const dir = ctx.project.dir;

test('a file gone from where it was is missing, with where it is used, until it is relinked', async () => {
  const cup = await run('import_file', { name: 'cup.webp', data: b64('cup') });
  const tea = await run('import_file', { name: 'tea.webp', data: b64('tea') });
  const hum = await run('import_file', { name: 'hum.mp3', data: b64('hum') });
  await run('put_composition', {
    name: 'drinks',
    composition: {
      meta: { duration: 2 },
      elements: [
        { id: 'a', type: 'image', props: { src: `media:${cup.id}`, w: 100, h: 100 } },
        { id: 'b', type: 'image', props: { src: `media:${tea.id}`, w: 100, h: 100 } },
        { id: 'c', type: 'image', props: { src: `media:${cup.id}`, x: 200, w: 100, h: 100 } },
        { id: 'bed', type: 'audio', props: { src: `media:${hum.id}` } },
      ],
    },
  });
  assert.deepEqual(await run('missing_media', {}), []);

  // deleted by hand (or lost from the browser's storage): listed, with the elements that show it
  fs.rmSync(path.join(dir, 'media/cup.webp'));
  fs.rmSync(path.join(dir, 'media/tea.webp'));
  const gone = await run('missing_media', {});
  assert.deepEqual(
    gone.map((m: any) => [m.src, m.path, m.kind, m.uses]),
    [
      [`media:${cup.id}`, 'media/cup.webp', 'image', [{ composition: 'drinks', elements: ['a', 'c'] }]],
      [`media:${tea.id}`, 'media/tea.webp', 'image', [{ composition: 'drinks', elements: ['b'] }]],
    ],
  );
  const lint = await run('lint', { composition: 'drinks', render: false });
  assert.deepEqual(
    lint.issues.filter((x: any) => x.rule === 'media/missing').map((x: any) => x.element ?? x.layer),
    ['a', 'b', 'c'],
  );

  // relinked to a file of another kind: refused
  await assert.rejects(run('relink_media', { media: `media:${cup.id}`, data: b64('x'), name: 'cup.mp3' }), /a picture/);
  // relinked by its bytes (what the Studio sends): beside where it was, under its own name, the id kept
  const r = await run('relink_media', { media: `media:${cup.id}`, data: b64('a new cup'), name: 'mug.webp' });
  assert.deepEqual(r, { src: `media:${cup.id}`, id: cup.id, path: 'media/mug.webp', name: 'mug.webp', also: [] });
  assert.equal((ctx.project.stageDoc('drinks') as any).elements[0].props.src, '/media/mug.webp');
  assert.equal((await run('get_composition', { name: 'drinks' })).elements[0].props.src, `media:${cup.id}`);
  assert.deepEqual(
    (await run('missing_media', {})).map((m: any) => m.src),
    [`media:${tea.id}`],
  );

  // relinked by path: the other missing files of that folder come back with it
  const found = fs.mkdtempSync(path.join(os.tmpdir(), 'found-'));
  fs.writeFileSync(path.join(found, 'tea.webp'), 'tea again');
  fs.writeFileSync(path.join(found, 'hum.mp3'), 'hum again');
  fs.rmSync(path.join(dir, 'media/hum.mp3'));
  const t = await run('relink_media', { media: 'tea.webp', path: path.join(found, 'tea.webp') });
  assert.equal(t.path, 'media/tea.webp');
  assert.deepEqual(t.also, [{ src: `media:${hum.id}`, id: hum.id, path: 'media/hum.mp3' }]);
  assert.equal(fs.readFileSync(path.join(dir, 'media/hum.mp3'), 'utf8'), 'hum again');
  assert.deepEqual(await run('missing_media', {}), []);
  const after = await run('lint', { composition: 'drinks', render: false });
  assert.ok(!after.issues.some((x: any) => x.rule === 'media/missing'));

  // a file that is there is not one to relink, and one with no Hub package behind it cannot be downloaded again
  await assert.rejects(run('relink_media', { media: `media:${cup.id}`, data: b64('x'), name: 'x.webp' }), /not a missing file/);
  fs.rmSync(path.join(dir, 'media/mug.webp'));
  await assert.rejects(run('refetch_media', { media: `media:${cup.id}` }), /did not come from MOGA Hub/);
});

test('a file named by an old path, gone, is relinked and named by its new id', async () => {
  await run('put_composition', {
    name: 'old',
    composition: { meta: { duration: 2 }, elements: [{ id: 'pic', type: 'image', props: { src: '/media/lost.png', w: 100, h: 100 } }] },
  });
  const gone = await run('missing_media', {});
  const lost = gone.find((m: any) => m.name === 'lost.png');
  assert.deepEqual(lost.uses, [{ composition: 'old', elements: ['pic'] }]);
  assert.equal(lost.id, undefined);
  const r = await run('relink_media', { media: '/media/lost.png', data: b64('png'), name: 'found.png' });
  assert.equal(r.path, 'media/found.png');
  assert.equal((await run('get_composition', { name: 'old' })).elements[0].props.src, r.src);
  assert.ok(!(await run('missing_media', {})).some((m: any) => m.name === 'lost.png'));
});

test('a file whose bytes are only on another device (its entry says why) is not missing: it is elsewhere', async () => {
  const film = await run('import_file', { name: 'film.webp', data: b64('film') });
  await run('put_composition', {
    name: 'away',
    composition: { meta: { duration: 2 }, elements: [{ id: 'f', type: 'image', props: { src: film.src, w: 100, h: 100 } }] },
  });
  assert.ok(setUpload(dir, 'media/film.webp', { device: 'MacBook', state: 'over-quota', need: 1000 }));
  fs.rmSync(path.join(dir, 'media/film.webp'));
  assert.ok(!(await run('missing_media', {})).some((m: any) => m.path === 'media/film.webp'));
  const [s] = await run('media_state', { path: 'media/film.webp' });
  assert.equal(s.phase, 'elsewhere');
  assert.deepEqual(s.only, { from: 'MacBook', why: 'over-quota', need: 1000 });
  // once nothing says why, a file not here is missing again
  setUpload(dir, 'media/film.webp', null);
  assert.ok((await run('missing_media', {})).some((m: any) => m.path === 'media/film.webp'));
});

test('public HTTP checks the project before consuming the upload and records the legacy path rewrite once', async (t) => {
  const local = createContext(tmpProject());
  t.after(() => local.renderer.close());
  const src = '/media/absent.png';
  await registry.run(
    'put_composition',
    {
      name: 'legacy',
      composition: { meta: { duration: 1 }, elements: [{ id: 'photo', type: 'image', props: { src } }] },
    },
    local,
  );
  const before = head(local.project)?.id;
  const handler = createHandler(local.project, { registry, ctx: local });
  const server = await listen(withProjects(createHandler(ctx.project, { registry, ctx }), () => handler));
  t.after(() => {
    server.close();
  });
  const root = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const at = root + '/p/p0000000002';
  const post = async (name: string, input?: object) =>
    (
      await fetch(at + '/api/ops/' + name, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
    ).json();
  const missing = { src, path: 'media/absent.png', name: 'absent.png', bytes: 0, kind: 'image', uses: [{ composition: 'legacy', elements: ['photo'] }] };
  assert.deepEqual(await post('missing_media'), { ok: true, result: [missing] });
  for (const [name, input, why] of [
    ['relink_media', { media: src }, /give the file/],
    ['relink_media', { media: src, data: b64('png') }, /name the file/],
    ['relink_media', { media: src, path: 'relative.png' }, /absolute/],
    ['refetch_media', {}, /media/],
    ['refetch_media', { media: src }, /did not come from MOGA Hub/],
  ] as const) {
    const error = await post(name, input);
    assert.equal(error.ok, false);
    assert.match(error.error, why);
    assert.match(error.ref, /^E-/);
    assert.ok(recent().some((e) => e.ev === 'op.' + name && e.surface === 'http' && e.ref === error.ref));
  }
  const upload = 'missing-rpc';
  assert.equal((await post('upload_part', { upload, offset: 0, data: b64('new ') })).result.bytes, 4);
  assert.equal((await post('upload_part', { upload, offset: 4, data: b64('picture') })).result.bytes, 11);
  const input = { media: src, upload, name: 'replacement.png', message: 'Found the picture' };
  local.project.config.view = { hub: '', token: '', project: '', name: 'Preview', include: [], allow_copy: false, size: 0, opened: '' };
  const denied = await (await requestOperation(at, 'relink_media', input)).json();
  assert.ok(!denied.ok && denied.ref && denied.error.includes('view of a public link'));
  assert.deepEqual(await (await requestOperation(at, 'missing_media', {})).json(), { ok: true, result: [missing] });
  assert.equal(head(local.project)?.id, before);
  delete local.project.config.view;
  const linked = await (await requestOperation(at, 'relink_media', input)).json();
  assert.ok(linked.ok);
  const id = linked.result.id;
  assert.deepEqual(linked.result, { src: 'media:' + id, id, path: 'media/replacement.png', name: 'replacement.png', also: [] });
  assert.equal(fs.readFileSync(path.join(local.project.dir, linked.result.path), 'utf8'), 'new picture');
  assert.equal((await post('get_composition', { name: 'legacy' })).result.elements[0].props.src, linked.result.src);
  assert.equal(fs.existsSync(path.join(ctx.project.dir, linked.result.path)), false);
  assert.deepEqual(await post('missing_media', { extra: true }), { ok: true, result: [] });
  const commit = head(local.project)!;
  assert.equal(commit.parent, before);
  assert.equal(commit.message, input.message);
});
