// Bringing files into a project, by what they are: media under media/, an asset definition as an asset, a skill under
// skills/; the library lists each where a person looks for it.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { execFileSync } from 'node:child_process';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

test('a file comes in as what it is, and shows in the library', async () => {
  const png = await run('import_file', { name: 'logo.png', data: b64(Buffer.from([0x89, 0x50, 0x4e, 0x47])) });
  assert.deepEqual(png, { kind: 'image', name: 'logo.png', path: 'media/logo.png' });
  const srt = await run('import_file', { name: '字幕.srt', data: b64('1\n00:00:00,000 --> 00:00:01,000\n你好\n') });
  assert.equal(srt.kind, 'subtitle');
  await assert.rejects(run('import_file', { name: 'logo.png', data: b64('x') }), /exists already/);
  await run('import_file', { name: 'logo.png', data: b64('x'), replace: true });

  const asset = await run('import_file', {
    name: 'badge.json',
    data: b64(JSON.stringify({ description: 'A small badge', type: 'rect', props: { w: 120, h: 40, fill: '#333' } })),
  });
  assert.deepEqual(asset, { kind: 'asset', name: 'badge', path: 'assets/badge.json' });
  await assert.rejects(run('import_file', { name: 'broken.json', data: b64('not json') }));

  const skill = await run('import_file', {
    name: 'SKILL.md',
    data: b64('---\nname: slow-down\ndescription: Make every motion calmer\n---\nHalve the speeds.\n'),
  });
  assert.deepEqual(skill, { kind: 'skill', name: 'slow-down', path: 'skills/slow-down/SKILL.md' });
  await assert.rejects(run('import_file', { name: 'notes.docx', data: b64('x') }), /does not know/);
  // a name is only a name: folders in it are dropped
  assert.equal((await run('import_file', { name: '../evil.png', data: b64('x') })).path, 'media/evil.png');

  // or copied from where it is on this computer (a file dropped on the Studio)
  const dropped = path.join(os.tmpdir(), `drop-${process.pid}.wav`);
  fs.writeFileSync(dropped, 'RIFF');
  assert.deepEqual(await run('import_file', { path: dropped }), { kind: 'audio', name: path.basename(dropped), path: `media/${path.basename(dropped)}` });

  const lib = await run('browse', { deep: true });
  const names = lib.items.map((r: { kind: string; name: string; media?: string }) => `${r.kind}:${r.name}:${r.media ?? ''}`);
  assert.ok(names.includes('media:media/logo.png:image'), names.join(' '));
  assert.ok(names.includes('media:media/字幕.srt:subtitle'));
  assert.ok(names.includes('asset:badge:motion'));
  assert.ok(names.some((n: string) => n.startsWith('skill:slow-down')));
});

test('a sound on disk is copied in as it is, not read into memory (a Buffer holds at most 2 GiB)', async () => {
  const src = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-drop-')), 'talk.wav');
  fs.writeFileSync(src, Buffer.alloc(3 << 20, 7));
  const v = await run('import_file', { path: src });
  assert.deepEqual(v, { kind: 'audio', name: 'talk.wav', path: 'media/talk.wav' });
  assert.ok(fs.readFileSync(path.join(ctx.project.dir, v.path)).equals(fs.readFileSync(src)));
  // dropped again, the same file; another of that name is refused unless it replaces it
  assert.deepEqual(await run('import_file', { path: src }), v);
  fs.appendFileSync(src, 'x');
  await assert.rejects(run('import_file', { path: src }), /exists already/);
  await run('import_file', { path: src, replace: true });
  assert.equal(fs.statSync(path.join(ctx.project.dir, v.path)).size, (3 << 20) + 1);
  assert.deepEqual(
    fs.readdirSync(path.join(ctx.project.dir, 'media')).filter((x) => x.includes('.part-')),
    [],
  );
});

test('a video on disk is used where it is: linked, not copied, played from there, and found again when it moves', async () => {
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-footage-'));
  const src = path.join(away, 'podcast.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=30:duration=2', '-pix_fmt', 'yuv420p', src]);
  const v = await run('import_file', { path: src });
  assert.deepEqual(v, { kind: 'video', name: 'podcast.mp4', path: src });
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'media', 'podcast.mp4')), 'not copied');
  assert.ok((await run('list_references', {})).some((r: any) => r.path === src && r.duration === 2));
  // a layer names it by its absolute path; the stage server gives its frames, and nothing outside the links
  await run('put_composition', {
    name: 'cut',
    composition: {
      meta: { width: 160, height: 90, fps: 30 },
      scenes: [{ id: 's', start: 0, end: 2, layers: [{ id: 'v', type: 'video', props: { src, x: 80, y: 45, w: 160, h: 90 } }] }],
    },
  });
  const server = await listen(createStageHandler(ctx.project), 0);
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/footage?fps=30&src=`;
  try {
    assert.equal((await fetch(at + encodeURIComponent(src) + '&n=10')).headers.get('content-type'), 'image/jpeg');
    assert.equal((await fetch(at + encodeURIComponent(path.join(away, 'other.mp4')) + '&n=0')).status, 403);
  } finally {
    server.close();
  }
  // moved: the project says which video is gone and where it was used, and follows it to where it is now
  const moved = path.join(away, 'moved.mp4');
  fs.renameSync(src, moved);
  assert.deepEqual(await run('missing_references', {}), [{ path: src, name: 'podcast.mp4', compositions: ['cut'] }]);
  assert.equal((await run('relink_reference', { from: src, to: moved })).path, moved);
  assert.deepEqual(await run('missing_references', {}), []);
  assert.equal(ctx.project.get('compositions', 'cut').scenes![0].layers![0].props!.src, moved);
  // copy=true still copies a video into the project
  assert.equal((await run('import_file', { path: moved, copy: true })).path, 'media/moved.mp4');
});

test('find_media lists media on this computer by kind and words, newest first, ready for import_file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-find-'));
  fs.mkdirSync(path.join(dir, 'Beach trip', 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Beach trip', 'drone.mp4'), 'x');
  fs.writeFileSync(path.join(dir, 'Beach trip', 'cover.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 'Beach trip', 'node_modules', 'skip.mp4'), 'x');
  fs.writeFileSync(path.join(dir, 'voice.mp3'), 'x');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const all = await run('find_media', { dir });
  assert.deepEqual(all.map((m: any) => m.name).sort(), ['cover.jpg', 'drone.mp4', 'voice.mp3']);
  const beach = await run('find_media', { dir, query: 'beach DRONE' });
  assert.deepEqual(
    beach.map((m: any) => [m.name, m.kind]),
    [['drone.mp4', 'video']],
  );
  assert.ok(path.isAbsolute(beach[0].path));
  assert.deepEqual(
    (await run('find_media', { dir, kind: 'audio' })).map((m: any) => m.name),
    ['voice.mp3'],
  );
  await assert.rejects(run('find_media', { dir: 'relative/dir' }), /absolute/);
});
