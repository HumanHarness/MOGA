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
        { id: 'a', type: 'image', props: { src: cup.src, w: 100, h: 100 } },
        { id: 'b', type: 'image', props: { src: tea.src, w: 100, h: 100 } },
        { id: 'c', type: 'image', props: { src: cup.src, x: 200, w: 100, h: 100 } },
        { id: 'bed', type: 'audio', props: { src: hum.src } },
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
      [cup.src, 'media/cup.webp', 'image', [{ composition: 'drinks', elements: ['a', 'c'] }]],
      [tea.src, 'media/tea.webp', 'image', [{ composition: 'drinks', elements: ['b'] }]],
    ],
  );
  const lint = await run('lint', { composition: 'drinks', render: false });
  assert.deepEqual(
    lint.issues.filter((x: any) => x.rule === 'media/missing').map((x: any) => x.element ?? x.layer),
    ['a', 'b', 'c'],
  );

  // relinked to a file of another kind: refused
  await assert.rejects(run('relink_media', { media: cup.src, data: b64('x'), name: 'cup.mp3' }), /a picture/);
  // relinked by its bytes (what the Studio sends): beside where it was, under its own name, the id kept
  const r = await run('relink_media', { media: cup.src, data: b64('a new cup'), name: 'mug.webp' });
  assert.deepEqual(r, { src: cup.src, id: cup.id, path: 'media/mug.webp', name: 'mug.webp', also: [] });
  assert.equal((ctx.project.stageDoc('drinks') as any).elements[0].props.src, '/media/mug.webp');
  assert.equal((await run('get_composition', { name: 'drinks' })).elements[0].props.src, cup.src);
  assert.deepEqual(
    (await run('missing_media', {})).map((m: any) => m.src),
    [tea.src],
  );

  // relinked by path: the other missing files of that folder come back with it
  const found = fs.mkdtempSync(path.join(os.tmpdir(), 'found-'));
  fs.writeFileSync(path.join(found, 'tea.webp'), 'tea again');
  fs.writeFileSync(path.join(found, 'hum.mp3'), 'hum again');
  fs.rmSync(path.join(dir, 'media/hum.mp3'));
  const t = await run('relink_media', { media: 'tea.webp', path: path.join(found, 'tea.webp') });
  assert.equal(t.path, 'media/tea.webp');
  assert.deepEqual(t.also, [{ src: hum.src, id: hum.id, path: 'media/hum.mp3' }]);
  assert.equal(fs.readFileSync(path.join(dir, 'media/hum.mp3'), 'utf8'), 'hum again');
  assert.deepEqual(await run('missing_media', {}), []);
  const after = await run('lint', { composition: 'drinks', render: false });
  assert.ok(!after.issues.some((x: any) => x.rule === 'media/missing'));

  // a file that is there is not one to relink, and one with no Hub package behind it cannot be downloaded again
  await assert.rejects(run('relink_media', { media: cup.src, data: b64('x'), name: 'x.webp' }), /not a missing file/);
  fs.rmSync(path.join(dir, 'media/mug.webp'));
  await assert.rejects(run('refetch_media', { media: cup.src }), /did not come from MOGA Hub/);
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
