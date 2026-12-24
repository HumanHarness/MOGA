// transform_elements on a TSX composition (ops/registry/tsx-transform.ts): moved by frame pixels, scaled, stretched
// and turned around a pivot, a keyframed value getting a keyframe at the moment shown; and its own x, y and z shifted
// (the axis handles, #2000) and its own rotateX, rotateY and rotate turned (the rotation rings, #2000).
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

test('a change on the same element again names its own first one, and only what others did in between refuses it', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'film.tsx');
  fs.writeFileSync(file, SOURCE);
  const ctx = createContext(dir);
  const run = (op: string, input: object) => registry.run(op, { composition: 'film', ...input }, ctx) as Promise<{ version?: string }>;
  const drag = (element: string, input: object) => run('transform_elements', { elements: [element], at: 0, move: { x: 0, y: 5 }, ...input });
  const y = (id: string) => new RegExp(`id="${id}"[^>]* y=\\{(\\d+)\\}`).exec(fs.readFileSync(file, 'utf8'))?.[1];
  await drag('dot', {});
  const base = ((await registry.run('history', { limit: 1 }, ctx)) as { id: string }[])[0]!.id;
  const first = await drag('dot', { base });
  assert.ok(first.version && first.version !== base);
  await assert.rejects(drag('dot', { base }), /changed since/);
  // another element changed by others is no reason to refuse
  await drag('plate', {});
  const second = await drag('dot', { base, own: [first.version] });
  assert.equal(y('dot'), '115');
  const own = [first.version, second.version!];
  // what others did to it after, or between two of the caller's own, still refuses
  await assert.rejects(drag('plate', { base, own }), /changed since/);
  await drag('dot', {});
  await assert.rejects(drag('dot', { base, own }), /changed since/);
  const third = await drag('dot', { base: second.version!, own: [] }).catch((e: Error) => e);
  assert.ok(third instanceof Error);
  // so does an undo of the caller's own
  await registry.run('undo', {}, ctx);
  await registry.run('undo', {}, ctx);
  await assert.rejects(drag('dot', { base, own }), /changed since/);
  // a cut and a delete look at the whole file the same way
  const now = ((await registry.run('history', { limit: 1 }, ctx)) as { id: string }[])[0]!.id;
  const moved = await drag('dot', { base: now });
  await assert.rejects(run('split_element', { element: 'dot', at: 2, base: now }), /changed since/);
  const cut = await run('split_element', { element: 'dot', at: 2, base: now, own: [moved.version] });
  await assert.rejects(run('delete_elements', { elements: ['dot'], base: now, own: [moved.version] }), /changed since/);
  await run('delete_elements', { elements: ['dot'], base: now, own: [moved.version, cut.version] });
  // a change that writes nothing has no version of its own
  assert.equal((await run('transform_elements', { elements: ['plate'], at: 0, move: { x: 0, y: 0 }, base: now })).version, undefined);
});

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
  // each element by its own change (the Studio's fit to the frame): plate stretched, dot scaled, in one write
  await registry.run(
    'transform_elements',
    {
      composition: 'film',
      elements: ['plate', 'dot'],
      at: 2,
      each: { plate: { stretch: { x: 2, y: 3 }, pivot: { x: 650, y: 180 }, move: { x: -10, y: 0 } }, dot: { scale: 1.5, pivot: { x: -195, y: 300 } } },
    },
    ctx,
  );
  assert.deepEqual([attrs('plate').scaleX, attrs('plate').scaleY, attrs('plate').y], ['{2}', '{3}', '{180}']);
  assert.equal(attrs('plate').x, '{[{at: 0, value: 200}, {at: 1, value: 640}, {at: 2, value: 1000}]}');
  assert.deepEqual([attrs('dot').x, attrs('dot').y, attrs('dot').scale], ['{-195}', '{300}', '{3}']);
  await assert.rejects(
    registry.run('transform_elements', { composition: 'film', elements: ['dot'], at: 0, shift: { x: 1 }, each: { dot: { scale: 2 } } }, ctx),
    /each/,
  );
});

// #2000: the preview's axis handles write a change of an element's own x, y and z (core/axis-handles.ts)
const DEPTH = `export default (
  <Composition id="deep" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} z={1000} lens={1000} />
    <Null id="ctl" x={40} />
    <Group id="card" start={1} duration={2}>
      <Rect id="plate" threeD w={200} h={100} x={300} y={200} z={[{ at: 0, value: 0 }, { at: 2, value: 100 }]} fill="#6b4f8a" />
    </Group>
    <Rect id="tied" threeD w={10} h={10} x={(t) => prop("ctl", "x")} y={100} fill="#fff" />
  </Composition>
);
`;

test('transform_elements shift moves own x, y and z, keying what has keyframes, and refuses what it cannot write', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'deep.tsx');
  fs.writeFileSync(file, DEPTH);
  const ctx = createContext(dir);
  const run = (i: object) => registry.run('transform_elements', { composition: 'deep', ...i }, ctx);
  const attrs = (id: string) => {
    const all = parseTsx(fs.readFileSync(file, 'utf8')).root[0]!;
    return id === 'tied' ? all.children[3]!.attrs : all.children[2]!.children[0]!.attrs;
  };
  // at 2 s plate's group has run 1 s: z is half-way, 50; only z moves, so x and y are not touched
  await run({ elements: ['plate'], at: 2, shift: { z: 30 } });
  assert.equal(attrs('plate').z, '{[{at: 0, value: 0}, {at: 1, value: 80}, {at: 2, value: 100}]}');
  assert.deepEqual([attrs('plate').x, attrs('plate').y], ['{300}', '{200}']);
  await run({ elements: ['plate'], at: 2, shift: { x: -12.5, y: 0.00001 } });
  assert.deepEqual([attrs('plate').x, attrs('plate').y], ['{287.5}', '{200}']);
  // one undo takes a whole drag back
  await registry.run('undo', {}, ctx);
  assert.equal(attrs('plate').x, '{300}');
  // refused, and nothing written: a link written in the file, a camera, a shift with another change, nothing to move,
  // and a write against a version its element changed since
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(run({ elements: ['tied'], at: 0, shift: { x: 5 } }), /worked out in the file/);
  await assert.rejects(run({ elements: ['cam'], at: 0, shift: { x: 5 } }), /Camera/);
  await assert.rejects(run({ elements: ['plate'], at: 0, shift: { x: 5 }, rotate: 10 }), /shift goes alone/);
  await assert.rejects(run({ elements: ['plate'], at: 0, shift: {} }), /moves nothing/);
  const base = ((await registry.run('history', { limit: 1 }, ctx)) as { id: string }[])[0]!.id;
  await run({ elements: ['tied'], at: 0, shift: { y: 5 } });
  const kept = fs.readFileSync(file, 'utf8');
  assert.notEqual(kept, before);
  await assert.rejects(run({ elements: ['tied'], at: 0, shift: { y: 5 }, base }), /changed since/);
  // another element changed since is no reason to refuse
  await run({ elements: ['plate'], at: 0, shift: { y: 5 }, base });
  assert.equal(attrs('tied').y, '{105}');
  assert.equal(attrs('plate').y, '{205}');
});

// #2000: the preview's rotation rings write a change of an element's own rotateX, rotateY and rotate (core/axis-rings.ts)
const TURNED = `export default (
  <Composition id="turned" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} z={1000} lens={1000} />
    <Null id="ctl" x={40} rotateY={20} />
    <Rect id="plate" threeD w={200} h={100} x={300} y={200} rotate={8} rotateY={[{ at: 0, value: 0 }, { at: 2, value: 60 }]} originZ={-40} fill="#6b4f8a" />
    <Rect id="tied" threeD w={10} h={10} x={100} y={100} rotateX={(t) => prop("ctl", "rotateY")} fill="#fff" />
  </Composition>
);
`;

test('transform_elements rotate { x, y, z } turns own rotateX, rotateY and rotate, keying what has keyframes, writing only what turns', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const file = path.join(dir, 'compositions', 'turned.tsx');
  fs.writeFileSync(file, TURNED);
  const ctx = createContext(dir);
  const run = (i: object) => registry.run('transform_elements', { composition: 'turned', ...i }, ctx);
  const attrs = (id: string) => parseTsx(fs.readFileSync(file, 'utf8')).root[0]!.children.find((c) => c.id === id)!.attrs;
  // at 1 s rotateY is half-way, 30: keyed there; rotate is plain and changes where it rests; rotateX, not turned, is
  // not written at all, nor is originZ
  await run({ elements: ['plate'], at: 1, rotate: { y: 15, z: -3 } });
  assert.equal(attrs('plate').rotateY, '{[{at: 0, value: 0}, {at: 1, value: 45}, {at: 2, value: 60}]}');
  assert.equal(attrs('plate').rotate, '{5}');
  assert.deepEqual([attrs('plate').rotateX, attrs('plate').originZ], [undefined, '{-40}']);
  await run({ elements: ['plate'], at: 0, rotate: { x: 12.25 } });
  assert.equal(attrs('plate').rotateX, '{12.25}');
  // one undo takes a whole drag back
  await registry.run('undo', {}, ctx);
  assert.equal(attrs('plate').rotateX, undefined);
  // refused, and nothing written: a link written in the file, a camera, a null, a turn with another change, nothing
  // to turn, a number with x, y and z
  const before = fs.readFileSync(file, 'utf8');
  await assert.rejects(run({ elements: ['tied'], at: 0, rotate: { x: 5 } }), /worked out in the file/);
  await assert.rejects(run({ elements: ['cam'], at: 0, rotate: { x: 5 } }), /Camera/);
  await assert.rejects(run({ elements: ['ctl'], at: 0, rotate: { y: 5 } }), /Null/);
  await assert.rejects(run({ elements: ['plate'], at: 0, rotate: { x: 5 }, move: { x: 1, y: 0 } }), /rotate by x, y and z goes alone/);
  await assert.rejects(run({ elements: ['plate'], at: 0, rotate: {} }), /turns nothing/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  // a turn the link does not touch still goes
  await run({ elements: ['tied'], at: 0, rotate: { z: 30 } });
  assert.equal(attrs('tied').rotate, '{30}');
  assert.equal(attrs('tied').rotateX, '{(t) => prop("ctl", "rotateY")}');
  // and one against a version its element changed since is refused
  const base = ((await registry.run('history', { limit: 1 }, ctx)) as { id: string }[])[0]!.id;
  await run({ elements: ['tied'], at: 0, rotate: { z: 5 } });
  const kept = fs.readFileSync(file, 'utf8');
  await assert.rejects(run({ elements: ['tied'], at: 0, rotate: { z: 5 }, base }), /changed since/);
  assert.equal(fs.readFileSync(file, 'utf8'), kept);
});
