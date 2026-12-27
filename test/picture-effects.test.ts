// A video's and an image's picture effects (issue 2660), beside what else is done to the clip: it is split, its effects
// saved as a preset for another picture, its boxes placed in the graph, and changed by the general edits of the file. The edits of the chain itself are walked at random in test/picture-effects-monkey.test.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dependencies } from '../core/tsx-dependencies.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { graphPath } from '../ops/tsx-nodes.ts';
import { layerGraph } from '../studio/features/graph-model.ts';
import { tmpProject } from './helpers.ts';

const rel = 'compositions/film.tsx';
const source = `export default (<Composition id="film" width={640} height={360} fps={30} duration={6}>
  <Video id="clip" src="/media/a.mp4" w={640} h={360} start={0} duration={4}>
    <HighPass id="low" />
    <Glow id="glow" radius={[{at:0,value:0},{at:2,value:20}]} />
    <Blur id="soft" radius={4} />
  </Video>
  <Image id="card" src="/media/a.png" w={640} h={360}>
    <Blur id="soft" radius={2} />
  </Image>
  <Image id="plain" src="/media/a.png" w={640} h={360} />
</Composition>);`;

function project() {
  const dir = tmpProject();
  const file = path.join(dir, rel);
  fs.writeFileSync(file, source);
  const ctx = createContext(dir);
  return {
    dir,
    ctx,
    run: (op: string, input: Record<string, unknown>) => registry.run(op, input, ctx),
    tree: () => parseTsx(fs.readFileSync(file, 'utf8')),
    layer: (id: string) => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children.find((c) => c.id === id)!,
  };
}
const held = (el: { children: { id: string; tag: string }[] }) => el.children.map((c) => `${c.tag} ${c.id}`);

test('a clip split in two keeps its effects on both parts', async () => {
  const p = project();
  await p.run('split_element', { composition: 'film', element: 'clip', at: 2 });
  const parts = p.tree().root[0]!.children.filter((c) => c.tag === 'Video');
  assert.deepEqual(parts.map(held), [
    ['HighPass low', 'Glow glow', 'Blur soft'],
    ['HighPass low', 'Glow glow', 'Blur soft'],
  ]);
  assert.deepEqual((await compileTsx(p.dir, rel)).diagnostics, []);
  await p.ctx.renderer.close();
});

test('the effects of a video are saved as a preset, and go on an image after the ones it has', async () => {
  const p = project();
  await p.run('save_preset', { path: rel, layer: 'clip', name: 'dream' });
  const { presets } = (await p.run('list_presets', { path: rel, layer: 'plain' })) as { presets: { ports: unknown; problems: string[] }[] };
  assert.deepEqual([presets[0]!.ports, presets[0]!.problems], [{ in: 'Pixel' }, []]);
  await p.run('apply_preset', { path: rel, layer: 'plain', preset: 'presets/dream.layer.tsx' });
  await p.run('apply_preset', { path: rel, layer: 'card', preset: 'presets/dream.layer.tsx' });
  assert.deepEqual(
    p.layer('plain').children.map((c) => c.tag),
    ['Glow', 'Blur'],
    'the sound effect stays with the video',
  );
  assert.deepEqual(
    p.layer('card').children.map((c) => c.tag),
    ['Blur', 'Glow', 'Blur'],
  );
  assert.ok([...p.layer('plain').children, ...p.layer('card').children].every((c) => c.attrs.in === undefined));
  assert.deepEqual((await compileTsx(p.dir, rel)).diagnostics, []);
  await assert.rejects(p.run('save_preset', { path: rel, layer: 'missing', name: 'x' }), /no <Layer>, <Video> or <Image>/);
  await p.ctx.renderer.close();
});

test('the general edits of the file change its effects as they change a sound’s, and what it cannot hold is refused', async () => {
  const p = project();
  const edit = (e: object) => p.run('edit_tsx', { path: rel, edit: e });
  await edit({ edit: 'rename', element: 'glow', to: 'shine' });
  await edit({ edit: 'move', element: 'shine', to: 'clip' });
  await edit({ edit: 'add', parent: 'clip', element: { tag: 'Shadow', id: 'under' }, at: 0 });
  assert.deepEqual(held(p.layer('clip')), ['Shadow under', 'HighPass low', 'Blur soft', 'Glow shine']);
  await edit({ edit: 'delete', elements: ['clip/soft'] });
  assert.deepEqual((await compileTsx(p.dir, rel)).diagnostics, []);
  const before = p.layer('clip');
  const output = { id: 'out', tag: 'Output', attrs: { in: '{ref("shine")}' } };
  await assert.rejects(p.run('write_tsx_nodes', { path: rel, layer: 'clip', edit: { edit: 'add', node: output, inputs: ['shine'] } }), /order written/);
  await assert.rejects(p.run('set_tsx_attr', { path: rel, element: 'clip/shine', attr: 'in', value: '{ref("under")}' }), /order written/);
  assert.deepEqual(p.layer('clip'), before);
  await p.ctx.renderer.close();
});

test('its graph runs from the layer itself to Output, a box where it was put, and its order is its wires', async () => {
  const p = project();
  assert.deepEqual(dependencies(p.tree()).diagnostics, []);
  await p.run('place_nodes', { path: rel, layer: 'clip', at: { clip: { x: 60, y: 80 }, soft: { x: 700, y: 80 }, low: { x: 1, y: 1 } } });
  await p.run('write_tsx_nodes', { path: rel, layer: 'clip', edit: { edit: 'delete', nodes: ['soft'] } });
  const places = JSON.parse(fs.readFileSync(path.join(p.dir, graphPath(rel)), 'utf8')).layers.clip;
  assert.deepEqual(places.nodes.clip, { x: 60, y: 80 });
  assert.ok(!('soft' in places.nodes));
  const g = layerGraph(p.layer('clip'), places);
  assert.deepEqual(
    g.boxes.map((b) => b.id),
    ['clip', 'glow', 'clip-out'],
  );
  assert.deepEqual(
    g.wires.map((w) => [w.from, w.to]),
    [
      ['clip', 'glow'],
      ['glow', 'clip-out'],
    ],
  );
  assert.ok(g.boxes[1]!.x > g.boxes[0]!.x && g.boxes[2]!.x > g.boxes[1]!.x);
  await p.ctx.renderer.close();
});
