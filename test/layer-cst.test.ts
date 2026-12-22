// A placement's colour space transform (docs/decisions/colour.md, "A colour space transform on a layer"): the graph's
// fixed node and the properties panel edit the same attributes through set_tsx_attrs, spaces and the switch hold their
// keys while strength eases, the media default stays as it was, and a project's colour configuration is not replaced by
// one that lacks a space a layer names. How it draws is tested in Rust (engine/src/gpu.rs layer_cst_*).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { cstUses } from '../ops/registry/cst-uses.ts';
import { layerCstAttrs } from '../core/tsx-inputs.ts';
import { tsxParams, propertyControl } from '../studio/features/tsx-keys.ts';
import { valueOf } from '../core/tsx-values.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
const FILM = 'compositions/cst.tsx';

function project(layers: string) {
  const dir = tmpProject();
  const ctx = createContext(dir);
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), 'test');
  fs.writeFileSync(
    path.join(dir, FILM),
    `export default (
    <Composition id="film" width={640} height={360} fps={24} duration={4}>
${layers}
    </Composition>
  );`,
  );
  return ctx;
}

test('a layer and its graph node share the colour space transform and its keys without touching the media preset', async (t) => {
  const ctx = project(`      <Video id="clip" src="media/clip.mp4" />
      <Video id="other" src="media/clip.mp4" />
      <Image id="still" src="media/p.png" />`);
  t.after(() => ctx.renderer.close());
  const dir = ctx.project.dir;
  await registry.run('interpret_media', { media: 'media/clip.mp4', colour: 'slog3-sgamut3cine' }, ctx);
  const table = () => fs.readFileSync(path.join(dir, 'library/media.json'), 'utf8');
  const saved = table();
  const read = () => parseTsx(fs.readFileSync(path.join(dir, FILM), 'utf8'));
  const params = () => tsxParams(FILM, read(), true).params;
  const graph = () => layerCstAttrs(read().root[0]!.children[0]!);
  assert.deepEqual(graph(), { cstEnabled: '{true}', cstSource: '"working"', cstTarget: '"working"', cstStrength: '{100}' });
  for (const node of ['clip', 'other', 'still']) {
    const values = params().filter((p) => p.node?.node === node && p.prop.startsWith('cst'));
    assert.deepEqual(
      values.map((p) => [p.prop, p.type, p.value, p.keyable]),
      [
        ['cstEnabled', 'boolean', true, true],
        ['cstSource', 'choice', 'working', true],
        ['cstTarget', 'choice', 'working', true],
        ['cstStrength', 'number', 100, true],
      ],
    );
  }
  assert.deepEqual(propertyControl(read(), 'other', 'Video', 'cstStrength', valueOf('{50}')).slider, { min: 0, max: 100, step: 1 });
  const sets = [
    { attr: 'cstTarget', value: '{[{at:0,value:"working"},{at:1,value:"logc3-awg3"}]}' },
    { attr: 'cstStrength', value: '{[{at:0,value:0},{at:2,value:100,ease:"linear"}]}' },
    { attr: 'cstEnabled', value: '{[{at:0,value:true},{at:3,value:false}]}' },
  ].map((s) => ({ ...s, element: 'clip' }));
  await registry.run('set_tsx_attrs', { path: FILM, sets }, ctx);
  const result = await compileTsx(dir, FILM);
  assert.deepEqual(
    result.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  for (const s of sets) {
    assert.ok(graph()[s.attr]?.includes('at'));
    const keys = params().find((p) => p.node?.node === 'clip' && p.prop === s.attr)!.stops!;
    assert.equal(keys.length, 2);
    assert.equal(keys[1]!.ease, s.attr === 'cstStrength' ? 'linear' : 'hold');
  }
  assert.equal(params().find((p) => p.node?.node === 'other' && p.prop === 'cstTarget')?.value, 'working');
  assert.equal(table(), saved);
});

test('a camera source is refused where the layer already decodes that camera, and an unknown space is refused', async (t) => {
  const ctx = project(`      <Video id="clip" src="media/clip.mp4" logPreset="applelog" />`);
  t.after(() => ctx.renderer.close());
  const dir = ctx.project.dir;
  await registry.run('set_tsx_attr', { path: FILM, element: 'clip', attr: 'cstSource', value: '"slog3-sgamut3cine"' }, ctx);
  const twice = await compileTsx(dir, FILM);
  assert.ok(
    twice.diagnostics.some((d) => d.code === 'cst-double-decode'),
    JSON.stringify(twice.diagnostics),
  );
  await registry.run('set_tsx_attr', { path: FILM, element: 'clip', attr: 'logEnabled', value: '{false}' }, ctx);
  assert.equal((await compileTsx(dir, FILM)).diagnostics.filter((d) => d.severity === 'error').length, 0);
  await registry.run('set_tsx_attr', { path: FILM, element: 'clip', attr: 'cstTarget', value: '"logc9"' }, ctx);
  assert.ok((await compileTsx(dir, FILM)).diagnostics.some((d) => d.severity === 'error' && /cstTarget/.test(d.message)));
});

test('set_project_colour refuses a configuration that lacks a space a layer transforms with, before writing anything', async (t) => {
  const ctx = project(`      <Video id="a" src="media/clip.mp4" cstTarget="ocio:Camera Log" />
      <Group id="g">
        <Image id="b" src="media/p.png" cstSource={[{at:0,value:"working"},{at:1,value:"ocio:Nowhere"}]} />
      </Group>
      <Image id="c" src="media/p.png" cstTarget="ocio:scene_linear" />`);
  t.after(() => ctx.renderer.close());
  const dir = ctx.project.dir;
  assert.deepEqual(
    cstUses(dir).map((u) => [u.element, u.attr, u.space]),
    [
      ['a', 'cstTarget', 'Camera Log'],
      ['g/b', 'cstSource', 'Nowhere'],
      ['c', 'cstTarget', 'scene_linear'],
    ],
  );
  const before = fs.readFileSync(path.join(dir, 'moga.json'), 'utf8');
  await assert.rejects(registry.run('set_project_colour', { config: FIXTURE, working: 'ACEScg' }, ctx), (e: Error) => {
    assert.match(e.message, /g\/b cstSource="ocio:Nowhere" \(the configuration has no such space\)/);
    assert.doesNotMatch(e.message, /Camera Log|scene_linear/);
    return true;
  });
  assert.equal(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(dir, 'media', 'colour')), false);
  // once the layer names a space the config has (by name, alias or role), the config is chosen
  await registry.run('set_tsx_attr', { path: FILM, element: 'g/b', attr: 'cstSource', value: '"ocio:acescg"' }, ctx);
  const chosen = await registry.run('set_project_colour', { config: FIXTURE, working: 'ACEScg' }, ctx);
  assert.equal((chosen as { mode: string }).mode, 'config');
});
