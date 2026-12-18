import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { layerLogAttrs } from '../core/tsx-inputs.ts';
import { tsxParams, propertyControl } from '../studio/features/tsx-keys.ts';
import { valueOf } from '../core/tsx-values.ts';

test('a layer and its source node share Log controls and keys without changing the media preset', async (t) => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const file = 'compositions/log.tsx';
  const src = path.join(dir, file);
  fs.mkdirSync(path.dirname(src), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/clip.mp4'), 'test');
  fs.writeFileSync(
    src,
    `export default (
    <Composition id="film" width={640} height={360} fps={24} duration={4}>
      <Video id="clip" src="media/clip.mp4" />
      <Video id="other" src="media/clip.mp4" />
      <Image id="still" src="media/p.png" />
    </Composition>
  );`,
  );
  await registry.run('interpret_media', { media: 'media/clip.mp4', colour: 'logc4-awg4' }, ctx);
  const table = () => fs.readFileSync(path.join(dir, 'library/media.json'), 'utf8');
  const saved = table();
  const read = () => parseTsx(fs.readFileSync(src, 'utf8'));
  const params = () => tsxParams(file, read(), true).params;
  const graph = () => layerLogAttrs(read().root[0]!.children[0]!);
  assert.equal(graph().logPreset, '"inherit"');
  for (const node of ['clip', 'other', 'still']) {
    const values = params().filter((p) => p.node?.node === node && p.prop.startsWith('log'));
    assert.deepEqual(
      values.map((p) => [p.prop, p.type, p.value, p.keyable]),
      [
        ['logEnabled', 'boolean', true, true],
        ['logPreset', 'choice', 'inherit', true],
        ['logStrength', 'number', 100, true],
      ],
    );
  }
  assert.deepEqual(propertyControl(read(), 'other', 'Video', 'logStrength', valueOf('{50}')).slider, { min: 0, max: 100, step: 1 });
  const sets = [
    { attr: 'logPreset', value: '{[{at:0,value:"inherit"},{at:1,value:"applelog"}]}' },
    { attr: 'logStrength', value: '{[{at:0,value:0},{at:2,value:100,ease:"linear"}]}' },
    { attr: 'logEnabled', value: '{[{at:0,value:true},{at:3,value:false}]}' },
  ].map((s) => ({ ...s, element: 'clip' }));
  await registry.run('set_tsx_attrs', { path: file, sets }, ctx);
  const result = await compileTsx(dir, file);
  assert.deepEqual(
    result.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  for (const s of sets) {
    assert.ok(graph()[s.attr]?.includes('at'));
    const keys = params().find((p) => p.node?.node === 'clip' && p.prop === s.attr)!.stops!;
    assert.equal(keys.length, 2);
    assert.equal(keys[1]!.ease, s.attr === 'logStrength' ? 'linear' : 'hold');
  }
  assert.equal(params().find((p) => p.node?.node === 'other' && p.prop === 'logPreset')?.value, 'inherit');
  assert.equal(table(), saved);
});
