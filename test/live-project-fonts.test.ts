// A project's own fonts are needed as soon as the composition opens, even on a lazy copy.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isBytes } from '../core/sync-patch.ts';
import { manifestOf } from '../ops/cloud.ts';
import { home, idOf } from '../ops/projects.ts';
import { hubUrl } from '../ops/hub-session.ts';
import { createContext } from '../ops/context.ts';
import { operation } from '../ops/operation.ts';
import { registry } from '../ops/registry.ts';
import { LiveSync, writes, type Agreed, type MediaMover } from '../ops/live-sync.ts';
import { addFont, installedFaces, projectFamilies } from '../ops/project-fonts.ts';
import { syncedBytes, syncedNow } from '../ops/sync-kinds.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const sheet = 'fonts/fonts.css';
const face = 'fonts/Field-Regular.ttf';
const css = '@font-face { font-family: "Field"; src: url("Field-Regular.ttf"); }\r\n';
const config = { 'moga.json': { name: 'Test', format: '3.0' }, 'components/card.tsx': 'export default 1' };
const files = { ...config, [sheet]: css, [face]: 'font data' };
const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file));

function setup(t: TestContext) {
  const room = memoryRoom();
  const data = new Map<string, Uint8Array>();
  const media: MediaMover = {
    lazy: true,
    upload: async (abs, _rel, f) => {
      data.set(f.sha256, fs.readFileSync(abs));
    },
    fetch: async (_rel, f, into) => (fs.writeFileSync(into, data.get(f.sha256)!), 'fetched'),
  };
  const join = async (dir: string, agreed?: Agreed) => {
    let latest: Agreed;
    const sync = new LiveSync(dir, 'p', {
      token: () => 'good',
      connect: () => room.connect('good'),
      gather: 0,
      media,
      agreed,
      onAgreed: (v) => {
        latest = structuredClone(v);
      },
    }).start();
    t.after(() => sync.stop());
    await settle();
    await sync.idle();
    assert.equal(sync.status().state, 'live', sync.status().error);
    return { dir, sync, last: () => latest };
  };
  return { room, join };
}

test('only the project font sheet and supported font files travel by live sync and cloud save', () => {
  const fonts = [face, 'fonts/Field.otf', 'fonts/Field.woff', 'fonts/Field.WOFF2'];
  assert.ok(syncedNow(sheet));
  for (const file of fonts) assert.ok(syncedBytes(file) && !syncedNow(file), file);
  for (const f of ['fonts/.secret.ttf', 'fonts/local.css', 'fonts/.env', 'fonts/secret.key', 'fonts/Field.ttf.partial', 'fonts/.git/file.ttf']) {
    assert.ok(!syncedNow(f) && !syncedBytes(f), f);
    assert.equal(manifestOf(project({ ...files, [f]: 'private' }), 'test').manifest.files[f], undefined, f);
  }
});

test('a lazy copy gets the font bytes immediately, keeps changes across reconnect and can delete the family', async (t) => {
  const { room, join } = setup(t);
  const a = await join(project(files));
  const b = await join(project({}));
  assert.deepEqual(projectFamilies(b.dir), ['Field']);
  assert.equal(room.saved.files[sheet], css);
  assert.ok(isBytes(room.saved.files[face]));
  assert.deepEqual(read(a.dir, face), read(b.dir, face));
  assert.equal(await b.sync.evict(face), false);
  b.sync.stop();
  const bytes = Buffer.from([0, 0xff, 0xfe, 1]);
  fs.writeFileSync(path.join(a.dir, face), bytes);
  a.sync.noteWrite(path.join(a.dir, face));
  await settle();
  const back = await join(b.dir, b.last());
  assert.deepEqual(read(b.dir, face), bytes);
  for (const f of [sheet, face]) fs.unlinkSync(path.join(b.dir, f));
  back.sync.noteWrite(path.join(b.dir, 'fonts'));
  await settle();
  for (const f of [sheet, face]) {
    assert.equal(room.saved.files[f], undefined);
    assert.ok(!fs.existsSync(path.join(a.dir, f)));
  }
});

function snapshot() {
  const dir = project(files);
  const { manifest } = manifestOf(dir, 'test');
  const baseFiles = Object.fromEntries(Object.entries(manifest.files).map(([r, f]) => [r, f.sha256]));
  fs.mkdirSync(path.join(home(), 'cloud'), { recursive: true });
  fs.writeFileSync(path.join(home(), 'cloud', idOf(dir) + '.json'), JSON.stringify({ hub: hubUrl(), dir, project: 'p', base: 'save', baseFiles, cache: {} }));
  return dir;
}

test('a room already carrying TSX dependencies recovers fonts only once, including after a restart', async (t) => {
  const { room, join } = setup(t);
  const peer = await join(project(config));
  assert.ok(room.saved.dependencies);
  const legacy = { files: structuredClone(room.saved.files), rev: room.saved.rev, projectFiles: true };
  const a = await join(snapshot(), legacy);
  assert.equal(room.saved.files[sheet], css);
  assert.deepEqual(read(peer.dir, face), read(a.dir, face));
  for (const f of [face, sheet]) fs.unlinkSync(path.join(a.dir, f));
  a.sync.noteWrite(path.join(a.dir, 'fonts'));
  await settle();
  a.sync.stop();
  room.restart();
  for (const agreed of [undefined, legacy]) {
    const copy = await join(snapshot(), agreed);
    for (const f of [face, sheet]) {
      assert.ok(!fs.existsSync(path.join(copy.dir, f)));
      assert.equal(room.saved.files[f], undefined);
    }
  }
});

test('a client that only knows projectFiles cannot join, resync or delete a project font', async (t) => {
  const { room, join } = setup(t);
  await join(project(files));
  const who = { id: 'u1', admin: false };
  room.restart();
  for (const projectFiles of [true, false]) {
    for (const msg of [
      { t: 'hello' as const, projectFiles },
      { t: 'resync' as const, projectFiles },
      { t: 'change' as const, projectFiles, seq: 1, changes: [{ file: sheet, path: [], del: true as const }] },
    ])
      assert.match(JSON.stringify((await room.core.receive('old', who, msg))[0]?.msg), /Update MOGA/);
  }
  assert.equal(room.saved.files[sheet], css);
});

test('add_font notifies the live copy and sends the sheet with its face in one change', async (t) => {
  const { room, join } = setup(t);
  const a = await join(project(config));
  const b = await join(project({}));
  const installed = installedFaces([path.join(import.meta.dirname, '../engine/fixture/fonts')]);
  assert.ok(installed.length);
  const op = operation('add_font');
  assert.ok(op.writes);
  const lookup = op.prepare;
  op.prepare = async () => installed;
  t.after(() => {
    op.prepare = lookup;
  });
  t.after(writes.watch(a.dir, (abs) => a.sync.noteWrite(abs)));
  const family = installed[0]!.family;
  const { files } = (await registry.run('add_font', { family }, createContext(a.dir))) as { files: string[] };
  await settle();
  await b.sync.idle();
  assert.deepEqual(projectFamilies(b.dir), [family]);
  assert.deepEqual(
    room.applied
      .at(-1)!
      .changes.map((c) => c.file)
      .sort(),
    files.sort(),
  );
  for (const f of files) assert.deepEqual(read(b.dir, f), read(a.dir, f));
});

test('a pre-upgrade shadow with fonts it never wrote cannot erase the font on reconnect', async (t) => {
  const { room, join } = setup(t);
  await join(project(files));
  const old = { projectFiles: true, rev: room.saved.rev, files: structuredClone(room.saved.files) };
  const b = await join(project(config), old);
  assert.deepEqual(projectFamilies(b.dir), ['Field']);
  assert.equal(read(b.dir, face).toString(), files[face]);
  assert.equal(room.saved.rev, old.rev);
});

test('the room rejects private font siblings and malformed font writes', async (t) => {
  const { room, join } = setup(t);
  await join(project(config));
  const rev = room.saved.rev;
  for (const [file, value] of [
    ['fonts/private.key', 'private'],
    ['pages/.env.js', 'private'],
    ['styles/.hidden/STYLE.md', 'private'],
    ['components/widget/card.png', 'legacy text'],
    [face, 'not a byte pointer'],
    [sheet, {}],
  ] as const) {
    const msg = { t: 'change' as const, seq: 1, projectFiles: true, projectSources: true, changes: [{ file, value, path: [] }] };
    const reply = await room.core.receive('bad', { id: 'u1', admin: false }, msg);
    assert.equal(reply[0]?.msg.t, 'error');
  }
  assert.equal(room.saved.rev, rev);
});

test('a newer tool panel does not prevent an older bound snapshot from supplying missing fonts', async (t) => {
  const { room, join } = setup(t);
  const panel = { title: 'New' };
  const peer = await join(project({ ...config, 'tool-panel.json': panel }));
  room.restart();
  const a = await join(snapshot());
  assert.equal(room.saved.files[sheet], css);
  assert.deepEqual(read(peer.dir, face), read(a.dir, face));
  assert.deepEqual(room.saved.files['tool-panel.json'], panel);
});

test('an already-connected old client is stopped before it hears a font addition', async (t) => {
  const { room, join } = setup(t);
  const a = await join(project({ ...config, 'moga.json': { name: 'Test', format: '2.0' } }));
  const old = room.connect('good');
  t.after(() => old.close());
  const received: unknown[] = [];
  old.onmessage = ({ data }) => received.push(JSON.parse(String(data)));
  old.onopen = () => old.send(JSON.stringify({ t: 'hello', projectFiles: true, keys: true }));
  await settle();
  assert.match(JSON.stringify(received), /"state"/);
  fs.mkdirSync(path.join(a.dir, 'fonts'));
  fs.writeFileSync(path.join(a.dir, sheet), css);
  fs.writeFileSync(path.join(a.dir, face), files[face]);
  a.sync.noteWrite(path.join(a.dir, 'fonts'));
  await settle();
  assert.match(JSON.stringify(received), /Update MOGA/);
  assert.ok(!JSON.stringify(received).includes(sheet));
  assert.equal(room.saved.files[sheet], css);
});

test('adding a font cannot write through a project fonts folder linked outside the project', () => {
  const outside = project({ 'fonts.css': 'private' });
  const dir = project(config);
  fs.symlinkSync(outside, path.join(dir, 'fonts'), 'junction');
  const installed = installedFaces([path.join(import.meta.dirname, '../engine/fixture/fonts')]);
  assert.throws(() => addFont(dir, installed[0]!.family, installed), /symbolic link/);
  assert.equal(read(outside, 'fonts.css').toString(), 'private');
  assert.deepEqual(fs.readdirSync(outside), ['fonts.css']);
});
