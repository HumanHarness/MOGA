// A code element's declared params (add_code's params): each one's default set as a "param:<name>" prop a keyframe can
// move, and the declaration kept on the element for the Studio's knobs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

test('declared params start at their defaults and stay on the element', async () => {
  const c = createContext(tmpProject());
  const params = {
    speed: { type: 'number', label: 'Speed', min: 0, max: 4, step: 0.1, unit: 'x', default: 1.5 },
    mood: { type: 'choice', options: ['calm', 'wild'], default: 'calm' },
  };
  await registry.run('add_code', { composition: 'teaser', id: 'dial', html: '<canvas></canvas>', params }, c);
  const comp = c.project.compiled({ composition: 'teaser' });
  const props = MG.layerProps(MG.layerOf(comp, 'dial')!, 0, comp);
  assert.equal(props['param:speed'], 1.5);
  assert.equal(props['param:mood'], 'calm');
  assert.equal((props.params as typeof params).speed.label, 'Speed');
  await assert.rejects(registry.run('add_code', { composition: 'teaser', id: 'bad', html: '<p></p>', params: { x: { label: 'no type' } } }, c));
});
