// Bringing files into a project, by what they are: media under media/, an asset definition as an asset, a skill under
// skills/; the library lists each where a person looks for it.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { head } from '../ops/history.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { createHandler, listen, withProjects } from '../server/http.ts';
import { seedComponent, tmpProject } from './helpers.ts';
import { patchJson } from './patch-json.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

test('a file comes in as what it is, and shows in the library', async () => {
  const png = await run('import_file', { name: 'logo.png', data: b64(Buffer.from([0x89, 0x50, 0x4e, 0x47])) });
  assert.deepEqual(png, {
    kind: 'image',
    name: 'logo.png',
    path: 'media/logo.png',
    id: 'logo',
    src: 'media/logo.png',
    describe: 'not described yet: when you first look at it, say what it shows with describe media:logo',
  });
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
  // anything else is kept as it is, for a code layer to load
  assert.deepEqual(await run('import_file', { name: 'notes.pages', data: b64('x') }), {
    kind: 'file',
    name: 'notes.pages',
    path: 'media/notes.pages',
    id: 'notes',
    src: 'media/notes.pages',
  });
  // a name is only a name: folders in it are dropped
  assert.equal((await run('import_file', { name: '../evil.png', data: b64('x') })).path, 'media/evil.png');

  // or copied from where it is on this computer (a file dropped on the Studio)
  const dropped = path.join(os.tmpdir(), `drop-${process.pid}.wav`);
  fs.writeFileSync(dropped, 'RIFF');
  assert.deepEqual(await run('import_file', { path: dropped }), {
    kind: 'audio',
    name: path.basename(dropped),
    path: `media/${path.basename(dropped)}`,
    id: `drop-${process.pid}`,
    src: `media/drop-${process.pid}.wav`,
  });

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
  assert.deepEqual(v, { kind: 'audio', name: 'talk.wav', path: 'media/talk.wav', id: 'talk', src: 'media/talk.wav' });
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

test('a 3D model comes in as a file, and a folder of one is copied whole, its textures beside it; a folder of code is linked', async () => {
  const glb = await run('import_file', { name: 'robot.glb', data: b64('glTF') });
  assert.equal(glb.kind, 'file');
  assert.equal(glb.path, 'media/robot.glb');
  const from = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-drop-')), 'miku');
  fs.mkdirSync(path.join(from, 'tex'), { recursive: true });
  fs.writeFileSync(path.join(from, 'miku.pmx'), 'PMX ');
  fs.writeFileSync(path.join(from, 'tex', 'hair.png'), 'png');
  fs.writeFileSync(path.join(from, 'tex', 'face.bmp'), 'bmp');
  fs.writeFileSync(path.join(from, '.DS_Store'), 'x');
  const model = await run('import_file', { path: from });
  assert.equal(model.kind, 'file');
  assert.equal(model.path, 'media/miku/miku.pmx');
  assert.equal(model.folder, 'media/miku');
  assert.equal(model.files, 3);
  assert.equal(model.src, model.path);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'media/miku/tex/face.bmp')));
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'media/miku/.DS_Store')));
  // the same folder again is the one there; a changed one is refused unless it replaces it
  assert.deepEqual(await run('import_file', { path: from }), model);
  fs.writeFileSync(path.join(from, 'tex', 'hair.png'), 'png2');
  await assert.rejects(run('import_file', { path: from }), /exists already/);
  await run('import_file', { path: from, replace: true });
  assert.equal(fs.readFileSync(path.join(ctx.project.dir, 'media/miku/tex/hair.png'), 'utf8'), 'png2');
  // the library lists them as files; the agent is told the model's folder in one line, with where to load it from
  const lib = await run('browse', { deep: true });
  const kept = lib.items.filter((r: { media?: string }) => r.media === 'file').map((r: { name: string }) => r.name);
  assert.ok(kept.includes('media/robot.glb') && kept.includes('media/miku/tex/face.bmp'), kept.join(' '));
  const { keptLine, keptAttrs } = await import('../ops/kept-files.ts');
  assert.equal(
    keptLine(ctx.project.dir, path.join(ctx.project.dir, 'media/miku')),
    '- media/miku/ (a 3D model and 2 files beside it: media/miku/miku.pmx; a code layer loads it from /media/miku/miku.pmx)',
  );
  assert.equal(keptAttrs(ctx.project.dir, 'media/robot.glb'), ' size="1 KB" url="/media/robot.glb"');
  assert.equal(keptAttrs(ctx.project.dir, 'media/logo.png'), '');
  // a folder of code is a codebase, linked where it is
  const code = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-code-'));
  fs.writeFileSync(path.join(code, 'package.json'), '{"name":"app"}');
  assert.equal((await run('import_file', { path: code })).kind, 'codebase');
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

test('a file is named by its id: moved or renamed, by MOGA or by hand, every element still finds it', async () => {
  const { id } = await run('import_file', { name: 'Coffee Cup.webp', data: b64('cup') });
  const src = `media:${id}`;
  assert.equal(id, 'coffee-cup');
  await run('put_composition', {
    name: 'cup',
    composition: { meta: { duration: 2 }, elements: [{ id: 'pic', type: 'image', props: { src: '/media/Coffee Cup.webp', w: 100, h: 100 } }] },
  });
  // a document that named it by its path names it by its id once read
  const doc = await run('get_composition', { name: 'cup' });
  assert.equal(doc.elements[0].props.src, src);
  const stageSrc = () => (ctx.project.stageDoc('cup') as any).elements[0].props.src;
  assert.equal(stageSrc(), '/media/Coffee Cup.webp');

  // filed in a folder by MOGA: the layer follows, the doc does not change
  const m = await run('move_media', { media: src, to: 'media/drinks/' });
  assert.deepEqual(m, { id, src: 'media/drinks/Coffee Cup.webp', from: 'media/Coffee Cup.webp', to: 'media/drinks/Coffee Cup.webp' });
  assert.equal(stageSrc(), '/media/drinks/Coffee Cup.webp');
  await assert.rejects(run('move_media', { media: src, to: 'media/drinks/cup.png' }), /extension/);
  await assert.rejects(run('move_media', { media: src, to: '../out.webp' }), /under media/);

  // renamed by hand in the file manager: found again by its size and bytes
  fs.renameSync(path.join(ctx.project.dir, 'media/drinks/Coffee Cup.webp'), path.join(ctx.project.dir, 'media/latte.webp'));
  assert.equal(stageSrc(), '/media/latte.webp');
  const table = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'library/media.json'), 'utf8'));
  assert.equal(table[id].path, 'media/latte.webp');

  // the library addresses it by id; an id the project does not have is a lint error
  const found = await run('search', { kind: 'media', query: 'latte' });
  assert.ok(
    found.some((r: { address: string }) => r.address === src),
    JSON.stringify(found),
  );
  await patchJson(run, { name: 'cup', patch: [{ op: 'replace', path: '/elements/0/props/src', value: 'media:gone' }] });
  const l = await run('lint', { composition: 'cup', render: false });
  assert.ok(
    l.issues.some((x: { rule: string }) => x.rule === 'media/unknown'),
    JSON.stringify(l.issues),
  );
  await run('remove', { kind: 'composition', id: 'cup' });
});

test('a compiled composition follows its file: moved by MOGA, moved by hand, or relinked', async () => {
  const src = `media:${(await run('import_file', { name: 'mug.webp', data: b64('mug') })).id}`;
  await run('put_composition', { name: 'mug', composition: { meta: { duration: 1 }, elements: [{ id: 'pic', type: 'image', props: { src, w: 10, h: 10 } }] } });
  // compiled() is kept until a file it is made from changes: the media table and the files it names are such files
  const compiledSrc = () => ctx.project.compiled({ composition: 'mug' }).groups[0]!.layers[0]!.props.src;
  assert.equal(compiledSrc(), '/media/mug.webp');
  await run('move_media', { media: src, to: 'media/cups/' });
  assert.equal(compiledSrc(), '/media/cups/mug.webp');
  fs.renameSync(path.join(ctx.project.dir, 'media/cups/mug.webp'), path.join(ctx.project.dir, 'media/mug2.webp'));
  assert.equal(compiledSrc(), '/media/mug2.webp');
  fs.rmSync(path.join(ctx.project.dir, 'media/mug2.webp'));
  await run('relink_media', { media: src, name: 'other.webp', data: b64('other') });
  assert.equal(compiledSrc(), '/media/other.webp');
  await run('remove', { kind: 'composition', id: 'mug' });
});

test('a compiled composition finds its missing file once it is back anywhere under media/, put there whole or written over another', async () => {
  const src = `media:${(await run('import_file', { name: 'jug.webp', data: b64('jug') })).id}`;
  await run('put_composition', { name: 'jug', composition: { meta: { duration: 1 }, elements: [{ id: 'pic', type: 'image', props: { src, w: 10, h: 10 } }] } });
  const compiledSrc = () => ctx.project.compiled({ composition: 'jug' }).groups[0]!.layers[0]!.props.src;
  const at = (rel: string) => path.join(ctx.project.dir, rel);
  // gone (another device moved it, and its bytes are still on their way): the stage names where it was
  fs.rmSync(at('media/jug.webp'));
  assert.equal(compiledSrc(), '/media/jug.webp');
  // it comes, in a folder of its own
  fs.mkdirSync(at('media/pots'), { recursive: true });
  fs.writeFileSync(at('media/pots/jug.webp'), 'jug');
  assert.equal(compiledSrc(), '/media/pots/jug.webp');
  // gone again; then another file in a folder that was already there becomes it, written over in place
  fs.writeFileSync(at('media/pots/lid.webp'), 'lid');
  fs.rmSync(at('media/pots/jug.webp'));
  assert.equal(compiledSrc(), '/media/pots/jug.webp');
  fs.writeFileSync(at('media/pots/lid.webp'), 'jug');
  assert.equal(compiledSrc(), '/media/pots/lid.webp');
  await run('remove', { kind: 'composition', id: 'jug' });
});

test('an edit that names a file by its path is undone in one step: the id it is read as is written by the edit itself', async () => {
  await run('import_file', { name: 'tea.webp', data: b64('tea') });
  await run('import_file', { name: 'tea2.webp', data: b64('tea2') });
  await run('put_composition', {
    name: 'tea',
    composition: { meta: { duration: 1 }, elements: [{ id: 'pic', type: 'image', props: { src: '/media/tea.webp', w: 10, h: 10 } }] },
  });
  const src = () => (ctx.project.get('compositions', 'tea') as any).elements[0].props.src;
  assert.equal(src(), 'media:tea');
  await run('edit_elements', { composition: 'tea', elements: [{ element: 'pic', props: { src: '/media/tea2.webp' } }] });
  assert.equal(src(), 'media:tea2');
  // reading it changed nothing since the edit: undo takes the edit back, not a rewrite recorded as made outside MOGA
  const state = await run('undo_state', {});
  assert.equal(state.undo.op, 'edit_elements');
  await run('undo', {});
  assert.equal(src(), 'media:tea');
  assert.equal((await run('undo_state', {})).redo.op, 'edit_elements');
  await run('redo', {});
  assert.equal(src(), 'media:tea2');
  await run('remove', { kind: 'composition', id: 'tea' });
});

test('rename: a composition, an asset or a component keeps every use of it', async () => {
  await run('put_asset', { name: 'chip', asset: { description: 'A chip', type: 'rect', props: { w: 80, h: 30, fill: '#345' } } });
  seedComponent(ctx.project.dir, {
    tag: 'x-dot',
    code: 'export default class extends HTMLElement { renderAt() {} }',
    schema: { title: 'Dot', description: 'A dot', properties: {} },
  });
  await run('put_composition', {
    name: 'inner',
    composition: {
      meta: { duration: 2 },
      elements: [
        { id: 'c', use: 'chip' },
        { id: 'd', type: 'component', props: { tag: 'x-dot' } },
      ],
    },
  });
  await run('put_composition', {
    name: 'outer',
    composition: { meta: { duration: 2 }, elements: [{ id: 'nest', type: 'composition', props: { composition: 'inner' } }] },
  });
  await run('move_to_folder', { items: [{ kind: 'composition', name: 'inner' }], folder: '片头' });

  const r = await run('rename', { kind: 'composition', from: 'inner', to: 'intro' });
  assert.deepEqual(r.updated, ['composition:outer']);
  assert.equal((await run('get_composition', { name: 'outer' })).elements[0].props.composition, 'intro');
  assert.ok(ctx.project.stageDoc('outer').precomps?.intro);
  const folders = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'library/folders.json'), 'utf8'));
  assert.equal(folders.items['composition:intro'], '片头');
  await assert.rejects(run('rename', { kind: 'composition', from: 'intro', to: 'outer' }), /already/);
  await assert.rejects(run('rename', { kind: 'composition', from: 'nope', to: 'x' }), /not found/);

  await run('rename', { kind: 'asset', from: 'chip', to: 'pill' });
  assert.equal((await run('get_composition', { name: 'intro' })).elements[0].use, 'pill');
  await run('rename', { kind: 'component', from: 'x-dot', to: 'x-spot' });
  assert.equal((await run('get_composition', { name: 'intro' })).elements[1].props.tag, 'x-spot');
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'components/x-spot')));
  const l = await run('lint', { composition: 'outer', render: false });
  assert.deepEqual(
    l.issues.filter((x: { severity: string }) => x.severity === 'error'),
    [],
  );
  for (const n of ['outer', 'intro']) await run('remove', { kind: 'composition', id: n });
});

test('a picture or video in the library carries a blurred placeholder, worked out once and kept', async () => {
  const { PNG } = await import('pngjs');
  const { thumbHashToRGBA } = await import('thumbhash');
  const png = new PNG({ width: 160, height: 90 });
  for (let i = 0; i < 160 * 90; i++) png.data.set([30, 160, 60, 255], i * 4);
  await run('import_file', { name: 'field.png', data: PNG.sync.write(png).toString('base64') });
  const row = (await run('browse', { deep: true })).items.find((r: { name: string }) => r.name === 'media/field.png');
  const got = thumbHashToRGBA(Buffer.from(row.placeholder, 'base64'));
  assert.ok(Math.abs(got.w / got.h - 16 / 9) < 0.2 && got.rgba[1] > got.rgba[0], `${got.w}x${got.h} ${got.rgba.slice(0, 3)}`);
  // kept under out/ by file: the next browse reads no picture
  const kept = JSON.parse(fs.readFileSync(path.join(ctx.outDir, 'placeholders.json'), 'utf8'));
  assert.equal(kept[path.relative(ctx.outDir, path.join(ctx.project.dir, 'media/field.png'))].placeholder, row.placeholder);
  // a file that is not a picture has none, and the library still lists it
  const broken = (await run('browse', { deep: true })).items.find((r: { name: string }) => r.name === 'media/logo.png');
  assert.equal(broken.placeholder, undefined);
});

test('a large file comes in parts, then import_file takes it whole', async () => {
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, n) => n % 256));
  assert.deepEqual(await run('upload_part', { upload: 'clip1', data: b64(bytes.subarray(0, 400)), offset: 0 }), { upload: 'clip1', bytes: 400 });
  // a part out of place is refused, so a lost or repeated part never makes a wrong file
  await assert.rejects(run('upload_part', { upload: 'clip1', data: b64(bytes.subarray(600)), offset: 600 }), /has 400 bytes/);
  assert.equal((await run('upload_part', { upload: 'clip1', data: b64(bytes.subarray(400)), offset: 400 })).bytes, 1000);
  const got = await run('import_file', { name: 'big.png', upload: 'clip1' });
  assert.equal(got.path, 'media/big.png');
  assert.ok(fs.readFileSync(path.join(ctx.project.dir, 'media/big.png')).equals(bytes));
  // taken once: the parts are gone
  await assert.rejects(run('import_file', { name: 'big.png', upload: 'clip1' }), /no upload clip1/);
});

test('project-scoped HTTP parts assemble in order and only the completed import changes project history', async (t) => {
  const target = createContext(tmpProject());
  t.after(() => target.renderer.close());
  const dest = createHandler(target.project, { registry, ctx: target });
  const server = await listen(withProjects(createHandler(ctx.project, { registry, ctx }), () => dest));
  t.after(() => {
    server.close();
  });
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/p/p0000000002';
  await registry.run('snapshot', { name: 'Before upload' }, target);
  const before = head(target.project)!.id;
  const upload = 'rpc27';
  const part = async (offset: number, data: string) => (await requestOperation(base, 'upload_part', { upload, offset, data: b64(data) })).json();
  assert.deepEqual(await part(0, 'first'), { ok: true, result: { upload, bytes: 5 } });
  const wrong = await part(3, 'overlap');
  assert.ok(!wrong.ok && wrong.ref && wrong.error.includes('has 5 bytes'));
  assert.deepEqual(await part(5, ' last'), { ok: true, result: { upload, bytes: 10 } });
  assert.equal(head(target.project)?.id, before);
  const input = { name: 'sound.wav', upload, message: 'Import the sound' };
  const reply = await (await requestOperation(base, 'import_file', input)).json();
  assert.deepEqual(reply, { ok: true, result: { kind: 'audio', name: input.name, path: 'media/sound.wav', id: 'sound', src: 'media/sound.wav' } });
  assert.equal(fs.readFileSync(path.join(target.project.dir, 'media/sound.wav'), 'utf8'), 'first last');
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'media/sound.wav')), false);
  const commit = head(target.project)!;
  // Media bytes and their derived ids stay outside the versioned project files.
  assert.equal(commit.id, before);
  const retry = await (await requestOperation(base, 'import_file', input)).json();
  assert.ok(!retry.ok && retry.ref && retry.error.includes('no upload'));
  assert.equal(head(target.project)?.id, commit.id);
  const asset = {
    name: 'imported.json',
    data: b64(JSON.stringify({ description: 'Badge', type: 'shape', props: { w: 20, h: 20 } })),
    message: 'Import the badge',
  };
  assert.deepEqual(await (await requestOperation(base, 'import_file', asset)).json(), {
    ok: true,
    result: { kind: 'asset', name: 'imported', path: 'assets/imported.json' },
  });
  assert.equal(head(target.project)?.parent, before);
  assert.equal(head(target.project)?.message, asset.message);
});

test('import_file with folder files what is new in that library folder, and leaves what the library had where it was', async () => {
  const shot = await run('import_file', {
    name: 'say-shot.png',
    data: b64('shot'),
    folder: '反馈',
  });
  const filedIn = async (folder: string, file: string) =>
    (
      (await run('browse', { kind: ['media'], folder })) as {
        items: { name: string }[];
      }
    ).items.some((r) => r.name === file);
  assert.ok(await filedIn('反馈', shot.path));
  // the folder is an ordinary one: renamed, the next file added in a message makes a new one in the interface's language
  await run('rename_folder', { folder: '反馈', to: '参考' });
  const again = await run('import_file', {
    name: 'say-shot.png',
    data: b64('shot'),
    folder: '反馈',
  });
  assert.equal(again.id, shot.id, 'the same bytes are the file already there');
  assert.ok(await filedIn('参考', shot.path), 'what the library had stays where it is filed');
  const tone = await run('import_file', {
    name: 'say-tone.wav',
    data: b64('RIFF'),
    folder: '反馈',
  });
  assert.ok(await filedIn('反馈', tone.path));
  // a folder that cannot be made is refused before anything comes in
  await assert.rejects(run('import_file', { name: 'say-bad.png', data: b64('x'), folder: '..' }), /invalid folder/);
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'media/say-bad.png')), false);
  // list_media names each file by the id a message or a note keeps
  assert.equal((await run('list_media', {})).find((m: { path: string }) => m.path === shot.path)?.id, shot.id);
});

test('a file a message or a note names by its id is found where it is now, after it moved', async () => {
  const c = ctx.chats.create('deepseek', 'teaser');
  const pic = await run('import_file', {
    name: 'mood.png',
    data: b64('mood'),
  });
  await run('move_media', { media: `media:${pic.id}`, to: 'media/refs/' });
  const n = await run('add_note', {
    composition: 'teaser',
    t: 1,
    text: '照这张图',
    mentions: [`media:${pic.id}`],
  });
  const words = ctx.chats.compose(c, {
    id: 'm',
    role: 'user',
    text: '改',
    at: new Date().toISOString(),
    quotes: [{ kind: 'note', composition: 'teaser', id: n.id }],
    refs: [{ kind: 'media', id: pic.id }],
  });
  // the note's picture is still a picture to look at, by the id look takes
  assert.match(words, new RegExp(`Reference pictures the person attached to the notes \\(media:${pic.id}\\)`));
  // the message's mention says where the file is now
  assert.match(words, /kind="media" path="media\/refs\/mood\.png" type="image"/);
});

test('half a folder copy is never listed or uploaded, and an old folder a stopped replace left aside is put back', async () => {
  const { leftOut } = await import('../ops/cloud.ts');
  const media = path.join(ctx.project.dir, 'media');
  // a copy still being written, as a stop part way leaves it
  fs.mkdirSync(path.join(media, `rig.part-${process.pid}/tex`), { recursive: true });
  fs.writeFileSync(path.join(media, `rig.part-${process.pid}/tex/skin.png`), 'half');
  const listed = (await run('list_media', {})) as { path: string }[];
  assert.ok(!listed.some((m) => m.path.includes('.part-')), 'the library does not list it');
  assert.equal(leftOut(`media/rig.part-${process.pid}/tex/skin.png`), true, 'an upload leaves it out');
  assert.equal(leftOut('media/rig/tex/skin.png'), false);
  // a replace stopped after moving the old folder aside and before the copy took its place
  const from = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-drop-')), 'rig');
  fs.mkdirSync(from);
  fs.writeFileSync(path.join(from, 'rig.glb'), 'v1');
  const first = await run('import_file', { path: from });
  fs.renameSync(path.join(media, 'rig'), path.join(media, 'rig.old-4242'));
  assert.ok(!((await run('list_media', {})) as { path: string }[]).some((m) => m.path.startsWith('media/rig')), 'neither is listed meanwhile');
  // the next import puts it back first, so the same folder again is the one there, with its id
  const again = await run('import_file', { path: from });
  assert.equal(again.id, first.id);
  assert.equal(fs.existsSync(path.join(media, 'rig.old-4242')), false);
  fs.rmSync(path.join(media, `rig.part-${process.pid}`), { recursive: true, force: true });
});
