// transform_elements on a TSX composition (ops/registry/tsx-transform.ts): moved by frame pixels, scaled, stretched
// and turned around a pivot, a keyframed value getting a keyframe at the moment shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
    </Group>
    <Rect id="dot" w={10} h={10} x={100} y={100} fill="#fff" />
  </Composition>
);
`;

test('transform_elements moves, scales and turns, keying what has keyframes at the moment shown', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const attrs = (id: string) => {
    const all = parseTsx(fs.readFileSync(file, 'utf8')).root[0]!;
    return id === 'dot' ? all.children[1]!.attrs : all.children[0]!.children[0]!.attrs;
  };
  // at 2 s plate is half-way: x 600
  await registry.run('transform_elements', { composition: 'film', elements: ['plate'], at: 2, move: { x: 50, y: -20 } }, ctx);
  assert.equal(attrs('plate').x, '{[{at: 0, value: 200}, {at: 1, value: 650}, {at: 2, value: 1000}]}');
  assert.equal(attrs('plate').y, '{180}');
  // a quarter turn about (0, 0) takes (100, 100) to (-100, 100), and doubles it
  await registry.run('transform_elements', { composition: 'film', elements: ['dot'], at: 0, rotate: 90, scale: 2, pivot: { x: 0, y: 0 } }, ctx);
  assert.deepEqual([attrs('dot').x, attrs('dot').y, attrs('dot').scale, attrs('dot').rotate], ['{-200}', '{200}', '{2}', '{90}']);
  // a side handle stretches along its own x, turned a quarter: (-200, 200) is 200 along it and 200 across, so 300 along
  await registry.run('transform_elements', { composition: 'film', elements: ['dot'], at: 0, stretch: { x: 1.5 }, pivot: { x: 0, y: 0 } }, ctx);
  assert.deepEqual(
    [attrs('dot').x, attrs('dot').y, attrs('dot').scale, attrs('dot').scaleX, attrs('dot').scaleY],
    ['{-200}', '{300}', '{2}', '{1.5}', undefined],
  );
  // a move on the frame in a space drawn at twice its size moves half as far in it
  await registry.run('transform_elements', { composition: 'film', elements: ['dot'], at: 0, move: { x: 10, y: 0 }, spaces: { dot: [2, 0, 0, 2, 0, 0] } }, ctx);
  assert.equal(attrs('dot').x, '{-195}');
  await assert.rejects(registry.run('transform_elements', { composition: 'film', elements: ['dot'], at: 0, anchor: { x: 0, y: 0 } }, ctx), /not yet/);
});
