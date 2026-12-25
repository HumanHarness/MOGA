// #1509: the receiving copy must compile. Matching room revisions alone does not prove it has the sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, parseFile, type Files } from '../core/sync-patch.ts';
import { home, idOf } from '../ops/projects.ts';
import { hubUrl } from '../ops/hub-session.ts';
import { manifestOf, writeInto } from '../ops/cloud.ts';
import { runOn } from '../hub/engine/run.ts';
import { createContext } from '../ops/context.ts';
import { LiveSync, type Agreed, type MediaMover } from '../ops/live-sync.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { packSource, sourceStatus } from '../ops/source-packages.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const main = 'compositions/main.tsx';
const source =
  'import Arrow from \'@moga/callouts/arrow-note.tsx\';\nexport default (<Composition id="main" width={1920} height={1080} fps={30} duration={4}><Arrow id="note" text="Hello" /></Composition>);\n';
const graph = 'compositions/graph.tsx';
const graphText = fs.readFileSync(path.join(import.meta.dirname, '../engine/fixture/source/layers.tsx'), 'utf8');
const save = { name: 'title-look', path: graph, layer: 'title', effects: true };
const preset = 'presets/title-look.layer.tsx';
const arrow = 'packages/@moga/callouts/arrow-note.tsx';
const config = { name: 'Coverage', format: '3.0', tokens: 'brand.tokens.json' };
const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');
const make = () => project({ 'moga.json': config, 'brand.tokens.json': { shade: 1 }, 'components/card.tsx': '// local TSX\n', [graph]: graphText });

async function addPackage(a: string) {
  const ctx = createContext(a);
  const dir = project({
    ...Object.fromEntries(['arrow-note.tsx', 'arrow-note/stage.tsx'].map((f) => [f, read(path.join(import.meta.dirname, '../engine/library/callouts'), f)])),
    'data/map.json': '{"a": 2, "b": 4}',
    'fonts.css': '/* test */',
    'compositions/helper.tsx': '// exact text\r\n',
  });
  const data = Buffer.from(packSource(dir, { name: '@moga/callouts', version: '2.0.0', title: 'Callouts', description: 'Notes that point.' }).bytes).toString(
    'base64',
  );
  await registry.run('import_package', { data }, ctx);
  await registry.run('save_preset', save, ctx);
  fs.writeFileSync(path.join(a, main), source);
}

async function check(a: string, b: string) {
  for (const rel of [
    main,
    arrow,
    'packages/@moga/callouts/data/map.json',
    'packages/@moga/callouts/compositions/helper.tsx',
    preset,
    'components/card.tsx',
    'brand.tokens.json',
  ])
    assert.equal(read(b, rel), read(a, rel), rel);
  const info = sourceStatus(new Project(b));
  assert.equal(info.length, 1);
  assert.equal(info[0]?.missing, false);
  assert.equal(info[0]?.modified, false);
  const result = await compileTsx(b, main);
  assert.ok(result.composition, JSON.stringify(result.diagnostics));
  const list = (await registry.run('list_presets', {}, createContext(b))) as { presets: { path: string }[] };
  assert.deepEqual(
    list.presets.map((p) => p.path),
    [preset],
  );
}

for (const when of ['before', 'after'])
  test('a package imported ' + when + ' joining compiles on the peer, with presets and tokens intact', async (t) => {
    const room = memoryRoom(),
      a = make(),
      b = project({});
    let agreed: Agreed | undefined;
    const connect = (dir: string) => {
      const c = new LiveSync(dir, 'p', {
        token: () => 'good',
        connect: () => room.connect('good'),
        gather: 0,
        ...(dir === b
          ? {
              agreed,
              onAgreed: (v: Agreed) => {
                agreed = structuredClone(v);
              },
            }
          : {}),
      }).start();
      t.after(() => c.stop());
      return c;
    };
    if (when === 'before') await addPackage(a);
    const local = connect(a);
    await settle();
    const peer = connect(b);
    await settle();
    if (when === 'after') {
      await addPackage(a);
      local.noteWrite(path.join(a, 'moga.json'));
      await settle();
    }
    assert.equal(local.status().state, 'live');
    assert.equal(peer.status().state, 'live');
    await check(a, b);
    peer.stop();
    fs.appendFileSync(path.join(a, 'components/card.tsx'), '// edit\n');
    fs.writeFileSync(path.join(a, 'brand.tokens.json'), '{\n  "shade": 2\n}\n');
    fs.appendFileSync(path.join(a, preset), '\n');
    local.noteWrite(path.join(a, preset));
    await settle();
    assert.ok(agreed);
    const back = connect(b);
    await settle();
    assert.equal(back.status().rev, room.saved.rev);
    await check(a, b);
  });

test('saving a preset through the remote project engine produces changes the next call sees', async (t) => {
  const old = process.env.MOGA_ENGINE_ROOT;
  process.env.MOGA_ENGINE_ROOT = project({});
  t.after(() => {
    if (old === undefined) delete process.env.MOGA_ENGINE_ROOT;
    else process.env.MOGA_ENGINE_ROOT = old;
  });
  const files: Files = { 'moga.json': config, [graph]: parseFile(graph, graphText) };
  const { changes } = await runOn(files, 'save_preset', save);
  assert.ok(changes.some((c) => c.file === preset));
  applyAll(files, changes);
  const { result } = await runOn(files, 'list_presets', {});
  assert.deepEqual(
    (result as { presets: { path: string }[] }).presets.map((p) => p.path),
    [preset],
  );
});

test('package font bytes travel through the media mover even on a lazy copy', async (t) => {
  const room = memoryRoom(),
    a = make(),
    b = project({});
  const data = new Map<string, Uint8Array>();
  const media: MediaMover = {
    upload: async (abs, rel) => {
      data.set(rel, fs.readFileSync(abs));
    },
    fetch: async (rel, _f, into) => (fs.writeFileSync(into, data.get(rel)!), 'fetched'),
  };
  const font = 'packages/@moga/test/fonts/title.woff2';
  const bytes = Buffer.from([0xff, 0, 0xfe, 1]);
  fs.mkdirSync(path.dirname(path.join(a, font)), { recursive: true });
  fs.writeFileSync(path.join(a, font), bytes);
  for (const dir of [a, b]) {
    const s = new LiveSync(dir, 'p', { token: () => 'good', connect: () => room.connect('good'), gather: 0, media: { ...media, lazy: dir === b } }).start();
    t.after(() => s.stop());
    await settle();
    await s.idle();
    if (dir === b) assert.equal(await s.evict(font), false);
  }
  assert.deepEqual(fs.readFileSync(path.join(b, font)), bytes);
});

test('neither local notifications nor remote files follow a symlink out of a project', async (t) => {
  const outside = project({ 'card.tsx': 'private' }),
    a = make(),
    b = project({});
  fs.symlinkSync(outside, path.join(b, 'components'), 'junction');
  const room = memoryRoom();
  const peer = new LiveSync(b, 'p', { connect: () => room.connect('good'), token: () => 'good', gather: 0 }).start();
  t.after(() => peer.stop());
  await settle();
  peer.noteWrite(path.join(b, 'components/card.tsx'));
  await settle();
  assert.equal(room.saved.files['components/card.tsx'], undefined);
  const other = new LiveSync(a, 'p', { connect: () => room.connect('good'), token: () => 'good', gather: 0 }).start();
  t.after(() => other.stop());
  await settle();
  assert.equal(room.saved.files['components/card.tsx'], '// local TSX\n');
  assert.equal(read(outside, 'card.tsx'), 'private');
});

test('a snapshot supplies the missing sources of an older room with the exact package record', async (t) => {
  const a = make();
  await addPackage(a);
  const room = memoryRoom();
  const other = project({ 'moga.json': read(a, 'moga.json'), [main]: read(a, main) });
  const connect = (dir: string) => new LiveSync(dir, 'p', { connect: () => room.connect('good'), token: () => 'good', gather: 0 }).start();
  const peer = connect(other);
  t.after(() => peer.stop());
  await settle();
  assert.equal(room.saved.files[arrow], undefined);
  const snapshot = connect(a);
  t.after(() => snapshot.stop());
  await settle();
  assert.equal(read(other, arrow), read(a, arrow));
  assert.ok((await compileTsx(other, main)).composition);
});

const card = 'components/card.tsx';
const tokens = 'brand.tokens.json';
const dependencies = { [card]: 'export default 1', [tokens]: { shade: 2 }, [preset]: 'title' };

function boundSnapshot(room = 'p') {
  const dir = project({ 'moga.json': config, ...dependencies });
  const { manifest } = manifestOf(dir, 'test');
  const baseFiles = Object.fromEntries(Object.entries(manifest.files).map(([r, f]) => [r, f.sha256]));
  fs.mkdirSync(path.join(home(), 'cloud'), { recursive: true });
  const file = path.join(home(), 'cloud', idOf(dir) + '.json');
  fs.writeFileSync(file, JSON.stringify({ hub: hubUrl(), dir, project: room, base: 'save', baseFiles, cache: {} }));
  return dir;
}

test('a bound snapshot supplies missing project files once, never undoing a later deletion after a restart', async (t) => {
  const old = process.env.MOGA_HOME;
  process.env.MOGA_HOME = project({});
  t.after(() => {
    if (old === undefined) delete process.env.MOGA_HOME;
    else process.env.MOGA_HOME = old;
  });
  const room = memoryRoom();
  const connect = (dir: string) => new LiveSync(dir, 'p', { connect: () => room.connect('good'), token: () => 'good', gather: 0 }).start();
  const first = connect(project({ 'moga.json': config, [graph]: graphText }));
  t.after(() => first.stop());
  await settle();
  const wrong = connect(boundSnapshot('different'));
  t.after(() => wrong.stop());
  await settle();
  for (const file of Object.keys(dependencies)) assert.equal(room.saved.files[file], undefined);
  const legacy = { files: structuredClone(room.saved.files), rev: room.saved.rev };
  // A pre-migration room can already have a newer copy of one file. Preserve it.
  const partial = memoryRoom();
  Object.assign(partial.saved, { rev: 1, files: { 'moga.json': config, [card]: 'newer' } });
  partial.restart();
  const recovering = new LiveSync(boundSnapshot(), 'p', { connect: () => partial.connect('good'), token: () => 'good', gather: 0 }).start();
  t.after(() => recovering.stop());
  await settle();
  assert.equal(read(recovering.dir, card), 'newer');
  assert.equal(partial.saved.files[preset], dependencies[preset]);
  assert.deepEqual(partial.saved.files[tokens], dependencies[tokens]);
  const a = boundSnapshot();
  const local = connect(a);
  await settle();
  for (const [file, v] of Object.entries(dependencies)) assert.deepEqual(room.saved.files[file], v, file);
  for (const file of Object.keys(dependencies)) fs.unlinkSync(path.join(a, file));
  local.noteWrite(path.join(a, card));
  await settle();
  local.stop();
  for (const file of Object.keys(dependencies)) assert.equal(room.saved.files[file], undefined);
  room.restart();
  const b = boundSnapshot();
  const restored = new LiveSync(boundSnapshot(), 'p', { connect: () => room.connect('good'), token: () => 'good', gather: 0, agreed: legacy }).start();
  t.after(() => restored.stop());
  const back = connect(b);
  t.after(() => back.stop());
  await settle();
  for (const file of Object.keys(dependencies)) {
    assert.equal(room.saved.files[file], undefined);
    assert.equal(fs.existsSync(path.join(b, file)), false);
    assert.equal(fs.existsSync(path.join(restored.dir, file)), false);
  }
});

test('a competing snapshot repair cannot overwrite a newer addition', async () => {
  const room = memoryRoom(),
    who = { id: 'u1', admin: false };
  const change = async (value: string) =>
    room.core.receive('new', who, { t: 'change', projectFiles: true, seq: 1, changes: [{ file: card, path: [], value }], recover: [card] });
  await room.core.receive('new', who, { t: 'hello', projectFiles: true });
  await change('new');
  await change('old');
  assert.equal(room.saved.files[card], 'new');
});

test('a first join downloads a newer package binary instead of uploading stale snapshot bytes', async (t) => {
  const room = memoryRoom();
  const font = 'packages/@moga/test/fonts/title.woff2';
  let bytes = Buffer.alloc(0);
  const media: MediaMover = {
    upload: async (abs) => {
      bytes = fs.readFileSync(abs);
    },
    fetch: async (_rel, _f, into) => (fs.writeFileSync(into, bytes), 'fetched'),
  };
  const join = async (value: string) => {
    const dir = project({ 'moga.json': config, [font]: value });
    const peer = new LiveSync(dir, 'p', { token: () => 'good', connect: () => room.connect('good'), gather: 0, media }).start();
    t.after(() => peer.stop());
    await settle();
    await peer.idle();
    return read(dir, font);
  };
  await join('new');
  const rev = room.saved.rev;
  assert.equal(await join('stale'), 'new');
  assert.equal(room.saved.rev, rev);
  assert.equal(bytes.toString(), 'new');
});

test('snapshot writes check links too', () => {
  const outside = project({ 'card.tsx': 'private' }),
    dir = project({});
  fs.symlinkSync(outside, path.join(dir, 'components'), 'junction');
  assert.throws(() => writeInto(dir, card, Buffer.from('new')), /symbolic link/);
  assert.equal(read(outside, 'card.tsx'), 'private');
});
