// The project tool panel, style packages, pages and component pictures on two copies and in a room from before.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isBytes } from '../core/sync-patch.ts';
import { PANEL_FILE, type ToolPanel } from '../core/tool-panel.ts';
import { manifestOf } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { LiveSync, writes, type Agreed, type MediaMover } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { projectSource, syncedNow, syncedBytes } from '../ops/sync-kinds.ts';
import { listStyles } from '../ops/taste.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const files = { 'moga.json': { name: 'Sources', format: '3.0' } };
const style = 'styles/field/STYLE.md';
const badge = 'components/my-card/badge.png';
const icon = 'pages/box/图片/徽章.png';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const read = (dir: string, file = badge) => fs.readFileSync(path.join(dir, file));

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
    const sync = new LiveSync(dir, 'p', { token: () => 'good', connect: () => room.connect('good'), gather: 0, media, agreed }).start();
    t.after(() => sync.stop());
    await settle();
    await sync.idle();
    assert.equal(sync.state, 'live', sync.status().error);
    return sync;
  };
  return { room, join, data };
}

test('only page sources, project style descriptions, tool panel data and supported pictures or fonts go live', () => {
  for (const f of [style, PANEL_FILE, 'pages/badge.html', 'pages/box/index.html', 'pages/box/box.css', 'pages/box/data.json'])
    assert.ok(projectSource(f) && syncedNow(f) && !syncedBytes(f), f);
  for (const f of [badge, icon, 'components/my-card/media/dot.WEBP', 'components/my-card/font.woff2', 'pages/box/font.OTF'])
    assert.ok(projectSource(f) && syncedBytes(f) && !syncedNow(f), f);
  for (const f of [
    'tool-panel.tsx',
    'styles/.private/STYLE.md',
    'styles/field/key.txt',
    'styles/field/sub/STYLE.md',
    'styles/../STYLE.md',
    'pages/.private/index.html',
    'pages/box/.env.js',
    'pages/box/token.key',
    'pages/box/node_modules/font.ttf',
    'pages/raw.exe',
    'components/.cache/a.png',
    'components/my-card/.private/logo.jpg',
    'components/my-card/.build/dot.png',
    'components/my-card/badge.png.partial',
  ]) {
    assert.ok(!syncedNow(f) && !syncedBytes(f), f);
    if (f.startsWith('tool-panel.') || f.includes('..')) continue;
    const { manifest } = manifestOf(project({ ...files, [f]: 'private' }), 'test');
    assert.ok(!(f in manifest.files), f);
  }
});

test('publishing a tool sends its inert description, and removal on the other copy reaches its author', async (t) => {
  const { room, join } = setup(t);
  const a = await join(project(files));
  const b = await join(project({}));
  for (const copy of [a, b]) t.after(writes.watch(copy.dir, (file) => copy.noteWrite(file)));
  const ctx = createContext(a.dir),
    other = createContext(b.dir);
  t.after(() => ctx.renderer.close());
  t.after(() => other.renderer.close());
  const toolSource = 'function panel(){return <GesturePad version={1} title="Orbit" mapping="position"/>}';
  await registry.run('put_tool_panel', { toolSource }, ctx);
  await settle();
  const panel = (await registry.run('tool_panel', {}, other)) as ToolPanel;
  assert.equal(panel.title, 'Orbit');
  assert.deepEqual(Object.keys(room.saved.files[PANEL_FILE] as object).sort(), ['control', 'id']);
  await registry.run('remove_tool_panel', { revision: panel.revision }, other);
  await settle();
  assert.equal(await registry.run('tool_panel', {}, ctx), null);
  assert.equal(room.saved.files[PANEL_FILE], undefined);
});

test('add_code sends the page named by the composition and undo removes both the page and its reference', async (t) => {
  const { join } = setup(t);
  const composition = 'compositions/film.tsx';
  const a = await join(project({ ...files, [composition]: 'export default <Composition id="film" width={1280} height={720} fps={30} duration={3} />;\n' }));
  const b = await join(project({}));
  t.after(writes.watch(a.dir, (file) => a.noteWrite(file)));
  const ctx = createContext(a.dir);
  t.after(() => ctx.renderer.close());
  const html = '<p>你好</p>';
  await registry.run('add_code', { composition: 'film', id: 'hello', html }, ctx);
  await settle();
  assert.equal(read(b.dir, 'pages/hello.html').toString(), html);
  assert.match(read(b.dir, composition).toString(), /pages\/hello\.html/);
  await registry.run('undo', {}, ctx);
  await settle();
  assert.ok(!fs.existsSync(path.join(b.dir, 'pages/hello.html')));
  assert.doesNotMatch(read(b.dir, composition).toString(), /pages\/hello\.html/);
  const file = 'pages/你好.html';
  fs.writeFileSync(path.join(a.dir, file), html);
  await registry.run('add_code', { composition: 'film', id: 'hello', file }, ctx);
  await settle();
  assert.equal(read(b.dir, file).toString(), html);
  assert.ok(read(b.dir, composition).toString().includes(file));
});

test('a lazy copy gets the exact style, pages and pictures at once, and follows replacements and removals', async (t) => {
  const { room, join } = setup(t);
  const source = {
    [style]: '---\r\nversion: 3\r\n---\r\nField\r\n',
    'pages/box/index.html': '<img src="图片/徽章.png">',
    'pages/box/box.css': 'img {width: 4px}',
  };
  const dir = project({ ...files, ...source, [badge]: '', [icon]: '' });
  for (const f of [badge, icon]) fs.writeFileSync(path.join(dir, f), png);
  const a = await join(dir);
  const b = await join(project({}));
  assert.equal(listStyles(b.dir).find((s) => s.name === 'field')?.version, 3);
  for (const [f, text] of Object.entries(source)) assert.equal(read(b.dir, f).toString(), text);
  for (const f of [badge, icon]) {
    assert.ok(isBytes(room.saved.files[f]));
    assert.deepEqual(read(b.dir, f), png);
    assert.equal(await b.evict(f), false);
  }
  const replacement = Buffer.from([0xff, 0, 0x80, 0x71]);
  fs.writeFileSync(path.join(b.dir, badge), replacement);
  b.noteWrite(path.join(b.dir, badge));
  await settle();
  assert.deepEqual(read(a.dir), replacement);
  for (const f of [badge, icon, ...Object.keys(source)]) fs.unlinkSync(path.join(a.dir, f));
  a.noteWrite(a.dir);
  await settle();
  for (const f of [badge, icon, ...Object.keys(source)]) assert.ok(!fs.existsSync(path.join(b.dir, f)), f);
});

test('a fresh copy recovers a lossless legacy SVG, even when no other copy is connected', async (t) => {
  const { room, join } = setup(t);
  const file = 'components/my-card/徽章.svg';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>徽章</text></svg>\r\n';
  Object.assign(room.saved, { rev: 1, owner: 'u1', files: { ...files, [file]: svg } });
  room.restart();
  const copy = await join(project({}));
  assert.equal(read(copy.dir, file).toString(), svg);
});

test('old component text cannot overwrite an original or turn a missing or damaged copy into a deletion or upload', async (t) => {
  const { room, join, data } = setup(t);
  const legacy = png.toString('utf8');
  Object.assign(room.saved, { rev: 1, owner: 'u1', files: { ...files, [badge]: legacy } });
  room.restart();
  const agreed = (): Agreed => ({ rev: 1, projectFiles: true, files: { ...files, [badge]: legacy } });
  const empty = await join(project({}));
  const damaged = await join(project({ ...files, [badge]: legacy }), agreed());
  assert.equal(data.size, 0);
  assert.ok(!fs.existsSync(path.join(empty.dir, badge)));
  assert.equal(room.saved.rev, 1);
  assert.equal(room.saved.files[badge], legacy);
  const original = () => {
    const dir = project({ ...files, [badge]: '' });
    fs.writeFileSync(path.join(dir, badge), png);
    return dir;
  };
  const author = await join(original());
  assert.ok(isBytes(room.saved.files[badge]));
  for (const copy of [author, empty, damaged]) assert.deepEqual(read(copy.dir), png);
  const newer = Buffer.from([0x89, 0, 0xff, 0x01]);
  fs.writeFileSync(path.join(author.dir, badge), newer);
  author.noteWrite(path.join(author.dir, badge));
  await settle();
  const rev = room.saved.rev;
  for (const dir of [original(), project({ ...files, [badge]: legacy }), project(files)]) {
    await join(dir, agreed());
    assert.deepEqual(read(dir), newer);
    assert.equal(room.saved.rev, rev);
  }
  fs.unlinkSync(path.join(author.dir, badge));
  author.noteWrite(path.join(author.dir, badge));
  await settle();
  const stale = await join(original(), agreed());
  assert.ok(!fs.existsSync(path.join(stale.dir, badge)));
  assert.equal(room.saved.files[badge], undefined);
});
