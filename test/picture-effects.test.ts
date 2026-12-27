// A video's and an image's picture effects (issue 2660), beside what else is done to the clip: it is split, its effects
// saved as a preset for another picture, its boxes placed in the graph, and the general edits of the file keep off its
// wires. The edits of the chain itself are walked at random in test/picture-effects-monkey.test.ts.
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
    <Glow id="glow" in={ref("clip")} radius={[{at:0,value:0},{at:2,value:20}]} />
    <Blur id="soft" in={ref("glow")} radius={4} />
    <Output id="clip-out" in={ref("soft")} />
  </Video>
  <Image id="card" src="/media/a.png" w={640} h={360}>
    <Blur id="soft" in={ref("card")} radius={2} />
    <Output id="card-out" in={ref("soft")} />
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
const wires = (el: { children: { id: string; attrs: Record<string, string> }[] }) => el.children.map((c) => [c.id, c.attrs.in]);

test('a clip split in two keeps its effects on both parts, each taking its own picture', async () => {
  const p = project();
  await p.run('split_element', { composition: 'film', element: 'clip', at: 2 });
  assert.deepEqual(wires(p.layer('clip')), wires(parseTsx(source).root[0]!.children[0]!));
  const second = p.tree().root[0]!.children.filter((c) => c.tag === 'Video')[1]!;
  assert.notEqual(second.id, 'clip');
  assert.deepEqual(wires(second), [
    ['low', undefined],
    ['glow', `{ref("${second.id}")}`],
    ['soft', '{ref("glow")}'],
    ['clip-out', '{ref("soft")}'],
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
    ['Glow', 'Blur', 'Output'],
    'the sound effect stays with the video',
  );
  assert.equal(p.layer('plain').children[0]!.attrs.in, '{ref("plain")}');
  assert.deepEqual(
    p.layer('card').children.map((c) => c.tag),
    ['Blur', 'Glow', 'Blur', 'Output'],
  );
  assert.equal(p.layer('card').children[1]!.attrs.in, '{ref("soft")}');
  assert.deepEqual((await compileTsx(p.dir, rel)).diagnostics, []);
  await assert.rejects(p.run('save_preset', { path: rel, layer: 'missing', name: 'x' }), /no <Layer>, <Video> or <Image>/);
  await p.ctx.renderer.close();
});

test('the general edits keep off the wires and put a sound effect before the picture', async () => {
  const p = project();
  const edit = (e: object) => p.run('edit_tsx', { path: rel, edit: e });
  for (const e of [
    { edit: 'delete', elements: ['clip/glow'] },
    { edit: 'rename', element: 'glow', to: 'shine' },
    { edit: 'move', element: 'glow', to: 'film' },
    { edit: 'add', parent: 'clip', element: { tag: 'Blur' } },
  ])
    await assert.rejects(edit(e), /write_tsx_nodes/, JSON.stringify(e));
  await assert.rejects(p.run('set_tsx_attr', { path: rel, element: 'clip/glow', attr: 'in', value: '{ref("soft")}' }), /wire/);
  assert.equal(p.layer('clip').children.length, 4);
  await p.run('set_tsx_attr', { path: rel, element: 'clip/glow', attr: 'radius', value: '{6}' });
  assert.equal(p.layer('clip').children[1]!.attrs.radius, '{6}');
  await edit({ edit: 'add', parent: 'clip', element: { tag: 'LowPass', id: 'high' } });
  assert.deepEqual(
    p.layer('clip').children.map((c) => c.id),
    ['low', 'high', 'glow', 'soft', 'clip-out'],
  );
  await p.ctx.renderer.close();
});

test('its graph runs from the layer itself to Output, a box where it was put, and names stay in their layer', async () => {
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
