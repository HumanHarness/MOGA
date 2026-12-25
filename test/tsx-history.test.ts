// A composition written in TSX is in the project's history like any other (ops/history.ts): set_tsx_attr and
// write_tsx_nodes are commits, undo and redo take them back and put them back, and a change made since by someone else
// (another device) to another attribute stays when one is undone, as live sync merges trees. history_diff lists what
// changed element by element.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { operationBody } from '../studio/operation-client.ts';
import { createHandler, listen } from '../server/http.ts';
import { AGENT_OPS, OUTSIDE_OPS } from '../agent/toolset.ts';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import * as history from '../ops/history.ts';
import { restore } from '../ops/history-restore.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxBoxesAt } from '../ops/tsx-compile.ts';
import { printTree } from '../core/tsx-tree.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';
import { anchor, pathAttrs } from '../core/pen.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const REPO = path.resolve(import.meta.dirname, '..');
const dir = jsonProject();
fs.mkdirSync(path.join(dir, 'compositions/shots'), { recursive: true });
fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/layers.tsx'));
fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/shots/two.tsx'));
fs.writeFileSync(path.join(dir, 'compositions/shots/two.graph.json'), '{"layers":{}}\n');
const ctx = createContext(dir);
after(() => ctx.renderer.close());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const file = path.join(dir, 'compositions/layers.tsx');
const attr = (id: string, name: string) => {
  const find = (els: any[]): any => els.map((e) => (e.id === id ? e : find(e.children))).find(Boolean);
  return find(parseTsx(fs.readFileSync(file, 'utf8')).root)?.attrs[name];
};

test('one undo restores both the chain and the boxes, including the first placement', async () => {
  const path = 'compositions/layers.tsx';
  const layer = 'title';
  const node = 'title-glow';
  const graph = file.replace('.tsx', '.graph.json');
  const pair = () => [fs.readFileSync(file, 'utf8'), fs.existsSync(graph) ? fs.readFileSync(graph, 'utf8') : null];
  for (const saved of [false, true]) {
    if (saved) await run('place_nodes', { path, layer, at: { [node]: { x: 840, y: 50 } } });
    const before = pair();
    const at = { [node]: { x: 360, y: 50 }, 'title-shadow': { x: 610, y: 50 } };
    await run('write_tsx_nodes', { path, layer, edit: { edit: 'order', node, after: 'title-draw' }, at });
    assert.match(attr(node, 'in'), /title-draw/);
    assert.match(attr('title-shadow', 'in'), /title-glow/);
    const after = pair();
    const boxes = JSON.parse(after[1]!).layers.title.nodes;
    assert.deepEqual(boxes[node], at[node]);
    assert.deepEqual(boxes['title-shadow'], at['title-shadow']);
    await run('undo', {});
    assert.deepEqual(pair(), before);
    await run('redo', {});
    assert.deepEqual(pair(), after);
    await run('undo', {});
  }
  await run('undo', {});
});

test('an effect card still inserts without a placement and one undo removes it', async () => {
  const before = fs.readFileSync(file, 'utf8');
  await run('write_tsx_nodes', {
    path: 'compositions/layers.tsx',
    layer: 'title',
    edit: { edit: 'add', node: { id: 'glow1', tag: 'Glow', attrs: { radius: '{8}' } }, inputs: ['title-draw'] },
  });
  assert.match(attr('glow1', 'in'), /title-draw/);
  assert.match(attr('title-shadow', 'in'), /glow1/);
  await run('undo', {});
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('history keeps the TSX compositions, in folders too, and their graph.json', () => {
  const t = history.tracked(ctx.project);
  for (const f of ['compositions/layers.tsx', 'compositions/shots/two.tsx', 'compositions/shots/two.graph.json']) assert.ok(t.includes(f), f);
});

test('an attribute set is a commit: undo takes it back to the byte, redo puts it back', async () => {
  const before = fs.readFileSync(file, 'utf8');
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'bar', attr: 'radius', value: '{12}' });
  assert.equal(attr('bar', 'radius'), '{12}');
  await run('write_tsx_nodes', { path: 'compositions/layers.tsx', layer: 'badge', edit: { edit: 'value', node: 'spark', attr: 'points', value: '{6}' } });
  assert.equal(attr('spark', 'points'), '{6}');
  await run('undo', {});
  assert.equal(attr('spark', 'points'), '{5}');
  await run('undo', {});
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  await run('redo', {});
  assert.equal(attr('bar', 'radius'), '{12}');
});

test("undo leaves another device's later change to another attribute where it is", async () => {
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'plate', attr: 'radius', value: '{40}' });
  // another device changes the title's words; live sync writes it and records it as theirs
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  const title = tree.root[0]!.children.find((l) => l.id === 'title')!;
  title.children.find((c) => c.id === 'words')!.attrs.text = '"Changed elsewhere"';
  fs.writeFileSync(file, printTree(tree));
  history.record(ctx.project, { author: { kind: 'person' }, op: 'sync', message: 'from another device', synced: true });
  await run('undo', {});
  assert.equal(attr('plate', 'radius'), '{28}');
  assert.equal(attr('words', 'text'), '"Changed elsewhere"');
});

test('repeated pen paths and shapes keep separate frame boxes alongside existing nodes', async () => {
  const path = 'compositions/layers.tsx';
  const before = parseTsx(fs.readFileSync(file, 'utf8'));
  await run('write_tsx_nodes', { path, layer: 'badge', edit: { edit: 'add', node: { id: 'rect1-shape', tag: 'Rect', attrs: { fill: '"#aaccee"' } } } });
  for (const [id, tag] of [
    ['pen', 'Path'],
    ['rect1', 'Rect'],
    ['pen-2', 'Path'],
    ['rect2', 'Rect'],
  ]) {
    const attrs = { ...(tag === 'Path' ? { d: '"M0 0 L50 0 L50 50 Z"' } : { w: '{50}', h: '{50}' }), fill: '"#336699"' };
    await run('write_tsx_nodes', { path, layer: null, edit: { edit: 'add', node: { id, tag, attrs } } });
  }
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  const ids = tree.root[0]!.children.slice(-4).map((l) => l.children[0]!.id);
  assert.equal(ids[0], 'outline');
  const boxes = await tsxBoxesAt(dir, path, [1]);
  assert.ok('frames' in boxes, JSON.stringify(boxes));
  const names = ['rect1-shape', ...ids];
  assert.deepEqual(
    boxes.frames[0]!.filter((b) => names.includes(b.id)).map((b) => b.id),
    names,
  );
  for (let i = 0; i < 5; i++) await run('undo', {});
  assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')), before);
});

test('adding a stroke and its width is one undo, even when two layers use the same path id', async () => {
  const path = 'compositions/layers.tsx';
  const before = parseTsx(fs.readFileSync(file, 'utf8'));
  const attrs = { d: '"M0 0 L100 0 L100 100 Z"', fill: '"#aaccee"' };
  for (const id of ['firstPen', 'secondPen']) {
    await run('write_tsx_nodes', { path, layer: null, edit: { edit: 'add', node: { id, tag: 'Path', attrs } } });
  }
  // Older files can have the same node id in different layers.
  await run('write_tsx_nodes', { path, layer: 'secondPen', edit: { edit: 'rename', node: 'outline-2', to: 'outline' } });
  const drawn = parseTsx(fs.readFileSync(file, 'utf8'));
  const element = drawn.root[0]!.id + '/secondPen/outline';
  await run('set_tsx_attrs', {
    path,
    sets: [
      { element, attr: 'stroke', value: '"#334477"' },
      { element, attr: 'strokeWidth', value: '{2.5}' },
    ],
  });
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  const paints = (id: string) => tree.root[0]!.children.find((l) => l.id === id)!.children.find((n) => n.id === 'outline')!.attrs;
  assert.deepEqual(paints('firstPen'), attrs);
  assert.deepEqual(paints('secondPen'), { ...attrs, stroke: '"#334477"', strokeWidth: '{2.5}' });
  await run('undo', {});
  assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')), drawn);
  await run('undo', {});
  await run('undo', {});
  await run('undo', {});
  assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')), before);
});

test('one undo removes a finished path with its layer and wires, or restores a converted shape', async () => {
  const path = 'compositions/layers.tsx';
  const before = parseTsx(fs.readFileSync(file, 'utf8'));
  const attrs = pathAttrs([anchor([20, 30]), anchor([100, 200], 10, 12)], false);
  await run('write_tsx_nodes', { path, layer: null, edit: { edit: 'add', node: { id: 'pen', tag: 'Path', attrs } } });
  assert.equal(attr('outline', 'd'), attrs.d);
  const penRows = async () => {
    const table: TimelineRows = await run('timeline_rows', { composition: path });
    assert.equal(table.version, history.head(ctx.project)?.id);
    return table.rows.filter((r) => r.id === 'pen' || r.id === 'pen/outline').map((r) => [r.id, r.tsx?.tag]);
  };
  const drawn = [
    ['pen', 'Layer'],
    ['pen/outline', 'Path'],
  ];
  assert.deepEqual(await penRows(), drawn);
  await run('undo', {});
  assert.deepEqual(await penRows(), []);
  assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')), before);
  await run('redo', {});
  assert.deepEqual(await penRows(), drawn);
  await run('undo', {});
  await run('convert_path', { path, element: 'badge/bar' });
  assert.ok(attr('bar', 'd'));
  await run('undo', {});
  assert.deepEqual(parseTsx(fs.readFileSync(file, 'utf8')), before);
});

test('a diff between versions names the element and attribute that changed', async () => {
  const from = history.head(ctx.project)!.id;
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'dot', attr: 'fill', value: '"#ff0000"' });
  const d = history.diff(ctx.project, from);
  const f = d.files.find((x) => x.path === 'compositions/layers.tsx')!;
  assert.equal(f.status, 'changed');
  assert.deepEqual(
    f.changes.map((c) => c.path),
    ['/root/layers/children/dots/children/dot/attrs/fill'],
  );
});

test('edits of a JSON and a TSX composition in turn undo one by one, the last first', async () => {
  // the headline's font size, wherever the document keeps it (scenes and layers, or elements once migrated)
  const size = () => {
    const find = (v: any): any =>
      Array.isArray(v) ? v.map(find).find((x) => x !== undefined) : v && typeof v === 'object' ? (v.id === 'headline' ? v : find(Object.values(v))) : undefined;
    return find(JSON.parse(fs.readFileSync(path.join(dir, 'compositions/teaser.json'), 'utf8')))?.props?.fontSize;
  };
  const was = { size: size(), radius: attr('bar', 'radius') };
  await run('set_props', { composition: 'teaser', element: 'headline', props: { fontSize: 153 } });
  await run('set_tsx_attr', { path: 'compositions/layers.tsx', element: 'bar', attr: 'radius', value: '{7}' });
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, { size: 153, radius: '{7}' });
  await run('undo', {});
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, { size: 153, radius: was.radius }, 'the TSX edit, the last, goes first');
  await run('undo', {});
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, was);
  await run('redo', {});
  await run('redo', {});
  assert.deepEqual({ size: size(), radius: attr('bar', 'radius') }, { size: 153, radius: '{7}' });
});

test('add_code records the page and composition together, including a later edit to just the page', async (t) => {
  const dir = jsonProject();
  const c = createContext(dir);
  t.after(() => c.renderer.close());
  const source = path.join(dir, 'compositions/film.tsx');
  const before = 'export default <Composition id="film" width={1280} height={720} fps={30} duration={3} />;\n';
  fs.writeFileSync(source, before);
  const go = (op: string, input: Record<string, unknown> = {}) => registry.run(op, input, c);
  const page = path.join(dir, 'pages/knot.html');
  const add = (html: string) => go('add_code', { composition: 'film', id: 'knot', html });
  await add('<p>one</p>');
  assert.deepEqual(
    history.head(c.project)!.changes.map((ch) => ch.path),
    ['compositions/film.tsx', 'pages/knot.html'],
  );
  await add('<p>two</p>');
  await go('undo');
  assert.equal(fs.readFileSync(page, 'utf8'), '<p>one</p>');
  await go('undo');
  assert.equal(fs.existsSync(page), false);
  assert.equal(fs.readFileSync(source, 'utf8'), before);
  await go('redo');
  assert.match(fs.readFileSync(source, 'utf8'), /pages\/knot.html/);
  await go('redo');
  assert.equal(fs.readFileSync(page, 'utf8'), '<p>two</p>');
});

test('history leaves hidden files, subfolders and symbolic links out of pages', { skip: process.platform === 'win32' }, (t) => {
  const c = createContext(jsonProject());
  t.after(() => c.renderer.close());
  const pages = path.join(c.project.dir, 'pages');
  fs.mkdirSync(path.join(pages, 'nested'), { recursive: true });
  for (const name of ['.env', '.env.html', 'script.ts', 'film.html', 'nested/other.html']) fs.writeFileSync(path.join(pages, name), name);
  fs.symlinkSync('.env', path.join(pages, 'link.html'));
  const list = () => history.tracked(c.project).filter((f) => f.startsWith('pages/'));
  assert.deepEqual(list(), ['pages/film.html']);
  const id = history.checkpoint(c.project);
  fs.renameSync(pages, pages + '-away');
  fs.symlinkSync(pages + '-away', pages);
  assert.deepEqual(list(), []);
  assert.throws(() => restore(c.project, id), /cannot restore page/);
});

test('a later remote change to the same TSX attribute, or a broken source, is never overwritten', async (t) => {
  const c = createContext(jsonProject());
  t.after(() => c.renderer.close());
  const source = path.join(c.project.dir, 'compositions/layers.tsx');
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), source);
  const go = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, c);
  const set = (element: string) => go('set_tsx_attr', { path: 'compositions/layers.tsx', element, attr: 'radius', value: '{12}' });
  const peer = (text: string) => {
    fs.writeFileSync(source, text);
    history.record(c.project, { author: { kind: 'person' }, op: 'sync', message: 'from another device', synced: true });
  };
  await set('plate');
  await set('bar');
  peer(fs.readFileSync(source, 'utf8').replace(/id="bar"([^>]*?)radius=\{12\}/, 'id="bar"$1radius={99}'));
  await go('undo');
  const current = fs.readFileSync(source, 'utf8');
  assert.match(current, /id="bar"[^>]*radius=\{99\}/);
  assert.match(current, /id="plate"[^>]*radius=\{28\}/);
  const broken = 'export default <Composition';
  peer(broken);
  await assert.rejects(go('redo'), /nothing to redo/);
  assert.equal(fs.readFileSync(source, 'utf8'), broken);
});

test('a refused graph replacement leaves the chain, positions and undo cursor intact', async (t) => {
  const dir = jsonProject();
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const file = path.join(dir, 'compositions/layers.tsx');
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), file);
  const run = (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx);
  const rel = 'compositions/layers.tsx';
  const layer = 'title';
  const graph = file.replace('.tsx', '.graph.json');
  const pair = () => [fs.readFileSync(file), fs.existsSync(graph) ? fs.readFileSync(graph) : null];
  history.checkpoint(ctx.project);
  const original = pair();
  for (const saved of [false, true]) {
    if (saved) await run('place_nodes', { path: rel, layer, at: { 'title-glow': { x: 800, y: 10 } } });
    const before = pair();
    const head = history.head(ctx.project)?.id;
    const rename = fs.renameSync;
    let changed = false;
    try {
      fs.renameSync = (from, to) => {
        if (to === graph && String(from).includes('.moga-')) {
          changed = !fs.readFileSync(file).equals(before[0]!);
          throw new Error('graph replacement refused');
        }
        rename(from, to);
      };
      await assert.rejects(
        run('write_tsx_nodes', { path: rel, layer, edit: { edit: 'order', node: 'title-glow', after: 'title-draw' }, at: { 'title-glow': { x: 350, y: 20 } } }),
        /graph replacement refused/,
      );
    } finally {
      fs.renameSync = rename;
    }
    assert.ok(changed);
    assert.deepEqual(pair(), before);
    assert.equal(history.head(ctx.project)?.id, head);
    if (saved) {
      await run('undo', {});
      assert.deepEqual(pair(), original);
      await run('redo', {});
      assert.deepEqual(pair(), before);
      await run('undo', {});
    }
  }
});

test('CLI and HTTP save the same splice, and the operation stays outside the MCP tool set', async (t) => {
  const name = 'write_tsx_nodes';
  assert.ok(!AGENT_OPS.has(name) && !OUTSIDE_OPS.has(name));
  const input = {
    path: 'compositions/layers.tsx',
    layer: 'title',
    edit: { edit: 'order', node: 'title-glow', after: 'title-draw' },
    at: { 'title-glow': { x: 350, y: 20 } },
  };
  const save = () => {
    const dir = jsonProject();
    fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, input.path));
    return dir;
  };
  const cli = save();
  execFileSync(process.execPath, [path.join(REPO, 'cli/moga.ts'), name, '--project', cli, '--input', JSON.stringify(input), '--json'], {
    env: { ...process.env, MOGA_ANALYTICS: '0', MOGA_FILE_MANAGER: 'off' },
    windowsHide: true,
  });
  const http = save();
  const c = createContext(http);
  t.after(() => c.renderer.close());
  const server = await listen(createHandler(c.project, { registry, ctx: c }));
  try {
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/api/ops`;
    const read = await fetch(`${base}/read_tsx`, { method: 'POST', body: JSON.stringify({ path: input.path }) });
    const opened = await read.json();
    assert.ok(opened.ok, opened.error);
    assert.match(opened.result.origin, /\S/);
    const body = operationBody(name, { ...input, ifOrigin: opened.result.origin });
    const response = await fetch(`${base}/${name}`, { method: 'POST', body: JSON.stringify(body) });
    assert.ok(response.ok, await response.text());
    for (const f of [input.path, 'compositions/layers.graph.json']) {
      assert.deepEqual(fs.readFileSync(path.join(cli, f)), fs.readFileSync(path.join(http, f)));
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(http, 'compositions/layers.graph.json'), 'utf8')).layers.title.nodes, input.at);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
