// #1558. Two people, real registry writes and per-copy history through the room.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as history from '../ops/history.ts';
import { createContext } from '../ops/context.ts';
import { commitOf, LiveSync, writes } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

test('undo and redo keep newer edits on both copies of a TSX composition', async (t) => {
  const file = 'compositions/layers.tsx';
  const source = fs.readFileSync(path.join(import.meta.dirname, '../engine/fixture/source/layers.tsx'), 'utf8');
  const room = memoryRoom('u1', undefined, 'org_team');
  async function join(token: string, dir: string) {
    const ctx = createContext(dir);
    const p = ctx.project;
    const sync = new LiveSync(dir, 'room-undo', {
      token: () => token,
      connect: () => room.connect(token),
      gather: 0,
      lock: (fn) => history.exclusiveAfter(dir, fn),
      commit: (from) => {
        if (!history.head(p)) history.checkpoint(p);
        else history.record(p, { ...commitOf(from), synced: true });
      },
    });
    const stop = writes.watch(dir, (abs) => sync.noteWrite(abs));
    t.after(async () => {
      stop();
      sync.stop();
      await ctx.renderer.close();
    });
    sync.start();
    await settle();
    const run = async (op: string, input = {}) => {
      await registry.run(op, input, ctx);
      await settle();
    };
    return {
      run,
      graph() {
        const graph = path.join(dir, 'compositions/layers.graph.json');
        const tree = parseTsx(fs.readFileSync(path.join(dir, file), 'utf8'));
        const title = tree.root[0]!.children.find((el) => el.id === 'title')!;
        return {
          inputs: title.children.map((el) => [el.id, el.attrs.in]),
          nodes: fs.existsSync(graph) ? JSON.parse(fs.readFileSync(graph, 'utf8')).layers.title.nodes : null,
        };
      },
      edit: (attrs: Record<string, number>) =>
        run('set_tsx_attrs', {
          path: file,
          sets: Object.entries(attrs).map(([attr, n]) => ({ element: 'bar', attr, value: '{' + n + '}' })),
        }),
      check(w: number, h: number, radius: number) {
        assert.equal(sync.status().state, 'live');
        const tree = parseTsx(fs.readFileSync(path.join(dir, file), 'utf8'));
        const attrs = tree.root[0]!.children[0]!.children.find((el) => el.id === 'bar')!.attrs;
        assert.deepEqual(
          [attrs.w, attrs.h, attrs.radius],
          [w, h, radius].map((v) => '{' + v + '}'),
          token,
        );
      },
    };
  }
  const a = await join('person:alice', project({ 'moga.json': { name: 'Edit', format: '2.0' }, [file]: source }));
  const b = await join('person:bob', project({ 'moga.json': { name: 'Empty' } }));
  const both = (w: number, h: number, r: number) => {
    a.check(w, h, r);
    b.check(w, h, r);
  };
  both(60, 180, 30);
  await a.edit({ w: 100, h: 200, radius: 20 });
  await b.edit({ w: 120 });
  both(120, 200, 20);
  await a.run('undo');
  both(120, 180, 30);
  await b.edit({ h: 240 });
  await a.run('redo');
  both(120, 240, 20);
  await a.run('undo');
  both(120, 240, 30);

  const before = a.graph();
  const insert = async (id: string, x: number) => {
    await a.run('write_tsx_nodes', {
      path: file,
      layer: 'title',
      edit: { edit: 'add', node: { id, tag: 'Glow', attrs: { radius: '{8}' } }, inputs: ['title-draw'] },
      at: { [id]: { x, y: 20 } },
    });
    const saved = a.graph();
    assert.deepEqual(saved.nodes[id], { x, y: 20 });
    assert.ok(saved.inputs.some(([node]) => node === id));
    assert.deepEqual(b.graph(), saved);
    return saved;
  };
  const first = await insert('first', 820);
  const second = await insert('second', 570);
  for (const [op, state] of [
    ['undo', first],
    ['redo', second],
    ['undo', first],
    ['undo', before],
  ] as const) {
    await a.run(op);
    assert.deepEqual(a.graph(), state);
    assert.deepEqual(b.graph(), state);
  }
});
