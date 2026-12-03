// Bringing files into a project, by what they are: media under media/, an asset definition as an asset, a skill under
// skills/; the library lists each where a person looks for it.
import { after, test } from 'node:test';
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

test('a 3D model comes in as a model, is told apart by its bytes when it has no name, and opens on its own', async () => {
  const { modelFormat } = await import('../runtime/model.ts');
  const glb = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(16)]);
  assert.deepEqual(await run('import_file', { name: 'robot.glb', data: b64(glb) }), { kind: 'model', name: 'robot.glb', path: 'media/robot.glb' });
  assert.equal((await run('import_file', { name: 'robot.bin', data: b64('x') })).kind, 'model-part');
  const lib = await run('browse', { deep: true });
  assert.ok(lib.items.some((r: { name: string; media?: string }) => r.name === 'media/robot.glb' && r.media === 'model'));
  // the web version hands the stage data: URLs, so the format comes from the bytes
  const ab = (b: Buffer | string) => new Uint8Array(Buffer.from(b)).buffer;
  assert.equal(modelFormat('../media/a.OBJ'), 'obj');
  assert.equal(modelFormat('data:application/octet-stream;base64,', ab(glb)), 'glb');
  assert.equal(modelFormat('data:', ab('ply\nformat ascii 1.0\n')), 'ply');
  assert.equal(modelFormat('data:', ab('Kaydara FBX Binary  \0')), 'fbx');
  assert.equal(modelFormat('data:', ab('{"asset":{"version":"2.0"}}')), 'gltf');
  assert.equal(modelFormat('data:', ab('solid x\nfacet normal 0 0 1\nendsolid x\n')), 'stl');
  assert.equal(modelFormat('data:', ab('# made by hand\nv 0 0 0\nv 1 0 0\n')), 'obj');
  // on its own, as an asset is: named by its stem inside the document (a path there would be inlined as media)
  const doc = ctx.project.assetDoc('media/robot.glb');
  assert.deepEqual(
    (doc.elements ?? []).map((e) => [e.id, e.use]),
    [['robot', 'robot']],
  );
  assert.equal(doc.assets?.robot?.type, 'model');
});
