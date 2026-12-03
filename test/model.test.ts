// Model layers (runtime/model.ts): a 3D model file someone made (glTF / GLB, OBJ, STL…) imported under media/ and
// drawn by three.js in its box. Needs Chromium, so it runs with the render tests in local `pnpm check`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject('code'));
const { PNG } = await import('pngjs');
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const b64 = (b: string | Buffer) => Buffer.from(b).toString('base64');

// a unit cube, as the three formats a person most often brings: GLB (red, and an animation that turns it a quarter
// a second), OBJ and ASCII STL (no materials: they take the layer's colour)
const CORNERS = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];
const FACES = [
  [0, 3, 2, 1],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [1, 2, 6, 5],
  [0, 4, 7, 3],
];
const triangles = FACES.flatMap(([a, b, c, d]) => [
  [a, b, c],
  [a, c, d],
]);
const obj = () => CORNERS.map((v) => `v ${v.join(' ')}`).join('\n') + '\n' + FACES.map((f) => `f ${f.map((i) => i + 1).join(' ')}`).join('\n') + '\n';
const stl = () =>
  'solid cube\n' +
  triangles.map((t) => `facet normal 0 0 0\n outer loop\n${t.map((i) => `  vertex ${CORNERS[i].join(' ')}`).join('\n')}\n endloop\nendfacet`).join('\n') +
  '\nendsolid cube\n';
function glb(): Buffer {
  const pos = new Float32Array(CORNERS.flat());
  const idx = new Uint16Array(triangles.flat());
  // a quarter turn around y a second, for 4 s
  const times = new Float32Array([0, 1, 2, 3, 4]);
  const rot = new Float32Array([0, 1, 2, 3, 4].flatMap((k) => [0, Math.sin((k * Math.PI) / 4), 0, Math.cos((k * Math.PI) / 4)]));
  const parts = [pos, idx, times, rot].map((a) => Buffer.from(a.buffer));
  const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  const views: { buffer: number; byteOffset: number; byteLength: number }[] = [];
  let at = 0;
  for (const p of parts) {
    views.push({ buffer: 0, byteOffset: at, byteLength: p.length });
    at += pad(p).length;
  }
  const bin = Buffer.concat(parts.map(pad));
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'cube' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.1, 0.1, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' },
      { bufferView: 2, componentType: 5126, count: 5, type: 'SCALAR', min: [0], max: [4] },
      { bufferView: 3, componentType: 5126, count: 5, type: 'VEC4' },
    ],
    animations: [{ name: 'turn', channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }], samplers: [{ input: 2, output: 3 }] }],
  };
  const j = Buffer.from(JSON.stringify(json));
  const jpad = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + jpad.length + 8 + bin.length, 8);
  const chunk = (b: Buffer, type: string) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(b.length, 0);
    h.write(type, 4);
    return Buffer.concat([h, b]);
  };
  return Buffer.concat([head, chunk(jpad, 'JSON'), chunk(bin, 'BIN\0')]);
}

/** The share of a picture's pixels in a box that are strongly one colour (r, g, b ≥ 0.5 of the strongest). */
function share(png: Buffer, box: { x: number; y: number; w: number; h: number }, test: (r: number, g: number, b: number) => boolean) {
  const P = PNG.sync.read(png);
  const k = P.width / 1920;
  let n = 0,
    all = 0;
  for (let y = Math.round(box.y * k); y < Math.round((box.y + box.h) * k); y++)
    for (let x = Math.round(box.x * k); x < Math.round((box.x + box.w) * k); x++) {
      const i = (y * P.width + x) * 4;
      all++;
      if (test(P.data[i], P.data[i + 1], P.data[i + 2])) n++;
    }
  return n / all;
}
const red = (r: number, g: number, b: number) => r > 120 && r > g * 2 && r > b * 2;
const green = (r: number, g: number, b: number) => g > 90 && g > r * 1.5 && g > b * 1.5;

test('a model file comes in as a model, lists as one, and add_model puts it in a box', async () => {
  for (const [name, data] of [
    ['cube.glb', glb()],
    ['cube.obj', obj()],
    ['cube.stl', stl()],
  ] as const)
    assert.deepEqual(await run('import_file', { name, data: b64(data) }), { kind: 'model', name, path: `media/${name}` });
  // an OBJ's materials come in beside it, and list as nothing of their own
  assert.equal((await run('import_file', { name: 'cube.mtl', data: b64('newmtl a\nKd 1 0 0\n') })).kind, 'model-part');
  const listed = (await run('list_media', {})).filter((m: { kind: string }) => m.kind === 'model').map((m: { path: string }) => m.path);
  assert.deepEqual(listed, ['media/cube.glb', 'media/cube.obj', 'media/cube.stl']);

  await run('put_composition', {
    name: 'models',
    composition: { version: 2, meta: { title: 'Models', width: 1920, height: 1080, fps: 30, duration: 4, background: '#ffffff' }, elements: [] },
  });
  const a = await run('add_model', { composition: 'models', src: 'media/cube.glb', x: 400, y: 540, w: 600, h: 600 });
  assert.deepEqual(a.box, { x: 400, y: 540, w: 600, h: 600 });
  assert.equal(a.element, 'cube');
  const b = await run('add_model', { composition: 'models', src: '/media/cube.stl', x: 1400, y: 540, w: 600, h: 600, color: '#20a040', rotateX: 30, spin: 45 });
  assert.equal(b.element, 'cube-2');
  await assert.rejects(run('add_model', { composition: 'models', src: 'media/none.glb' }), /no file at/);
  await assert.rejects(run('add_model', { composition: 'models', src: 'media/cube.mtl' }), /not a 3D model/);
  const lint = (await run('lint', { composition: 'models', render: false })).issues.filter((x: any) => x.rule.startsWith('model/'));
  assert.deepEqual(lint, []);
});

test('a model is drawn in its box, in its own colours or the layer colour, and turns with time in any order', async () => {
  const shot = async (t: number[]) => {
    const r = await run('still', { composition: 'models', t });
    return Object.fromEntries(r.map((x: { t: number; file: string }) => [x.t, fs.readFileSync(path.join(ctx.project.dir, x.file))]));
  };
  const a = await shot([0, 1.5]);
  const left = { x: 100, y: 240, w: 600, h: 600 },
    right = { x: 1100, y: 240, w: 600, h: 600 };
  // the GLB's red material on the left, the STL in the layer's green on the right, nothing of either outside its box
  assert.ok(share(a[0], left, red) > 0.1, `red cube: ${share(a[0], left, red)}`);
  assert.ok(share(a[0], right, green) > 0.1, `green cube: ${share(a[0], right, green)}`);
  assert.equal(
    share(a[0], { x: 800, y: 0, w: 200, h: 1080 }, (r, g, b) => r < 200 || g < 200 || b < 200),
    0,
  );
  // the animation (left) and the spin (right) move them, and a frame is the same whichever came first
  const differs = (x: Buffer, y: Buffer, box: typeof left) => {
    const A = PNG.sync.read(x),
      B = PNG.sync.read(y);
    const k = A.width / 1920;
    let n = 0;
    for (let yy = Math.round(box.y * k); yy < Math.round((box.y + box.h) * k); yy++)
      for (let xx = Math.round(box.x * k); xx < Math.round((box.x + box.w) * k); xx++) {
        const i = (yy * A.width + xx) * 4;
        if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 60) n++;
      }
    return n / (box.w * box.h * k * k);
  };
  assert.ok(differs(a[0], a[1.5], left) > 0.02, 'the animation did not turn the GLB');
  assert.ok(differs(a[0], a[1.5], right) > 0.02, 'spin did not turn the STL');
  const b = await shot([1.5, 0]);
  for (const t of [0, 1.5]) for (const box of [left, right]) assert.ok(differs(a[t], b[t], box) < 0.001, `frame at ${t} s differs by order`);
});

test('an OBJ is drawn, and an element naming no model file is a lint error', async () => {
  await run('add_model', { composition: 'models', src: 'media/cube.obj', id: 'box', x: 960, y: 900, w: 300, h: 300, color: '#20a040' });
  const r = await run('still', { composition: 'models', t: [0] });
  const png = fs.readFileSync(path.join(ctx.project.dir, r[0].file));
  // its own .mtl (cube.mtl, red) names no material the faces use, so it keeps the layer colour
  assert.ok(share(png, { x: 810, y: 750, w: 300, h: 300 }, (rr, g, b) => green(rr, g, b) || red(rr, g, b)) > 0.1);
  await run('patch_composition', { name: 'models', patch: [{ op: 'replace', path: '/elements/box/props/src', value: '' }] });
  const lint = (await run('lint', { composition: 'models', render: false })).issues.filter((x: any) => x.rule === 'model/empty');
  assert.equal(lint.length, 1);
});

test('a model under media/ is looked at on its own like an asset: on a turntable, with a timeline', async () => {
  const tl = await run('timeline', { asset: 'media/cube.glb' });
  assert.equal(tl.duration, 12);
  const r = await run('still', { asset: 'media/cube.glb', t: [0] });
  const png = fs.readFileSync(path.join(ctx.project.dir, r[0].file));
  assert.ok(share(png, { x: 560, y: 140, w: 800, h: 800 }, red) > 0.1);
  await assert.rejects(run('still', { asset: 'media/none.glb', t: [0] }));
});
