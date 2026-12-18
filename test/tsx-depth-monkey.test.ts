// DEPTH_SEED replays a shuffled deck. Every edit crosses the registry, history and compiler.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxBoxesAt } from '../ops/tsx-compile.ts';
import { tmpProject } from './helpers.ts';
import { visibleTransform } from '../core/layer-depth.ts';
import type { ElementParams } from '../core/params.ts';
import type { TimelineRows } from '../core/timeline-edit-rpc.ts';

const deck = ['toggle', 'pivot', 'keys', 'link', 'seek', 'hide', 'reopen', 'toggle', 'toggle'] as const;
const file = 'compositions/film.tsx';
const initial = `export default (<Composition id="film" width={720} height={480} fps={30} duration={3}>
  <Null id="rig" rotate={25} />
  <Camera id="cam" x={360} y={240} lens="50mm" duration={1} />
  <Rect id="card" position={[{at:0,value:[360,240,40]},{at:2,value:[370,235,50]}]} w={150} h={120} fill="#f5a524"
    rotate={5} rotateX={t=>prop("rig","rotate")} rotateY={[{at:0,value:30},{at:2,value:60}]} scaleZ={1.2} originZ={-55} threeD />
</Composition>);`;
for (const seed of process.env.DEPTH_SEED ? [Number(process.env.DEPTH_SEED)] : [1748, 1644])
  test('layer depth and history seed ' + seed, async () => {
    const dir = tmpProject();
    const absolute = path.join(dir, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, initial);
    let ctx = createContext(dir);
    const read = () => fs.readFileSync(absolute, 'utf8');
    const run = (op: string, i: Record<string, unknown>) => registry.run(op, i, ctx);
    let state = seed;
    const pick = (n: number) => Math.floor(((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
    let on = true,
      hidden = false,
      t = 0;
    const check = async () => {
      const tree = parseTsx(read());
      const el = tree.root[0]!.children.find((e) => e.id === 'card')!;
      for (const k of ['originZ', 'rotateX', 'rotateY', 'scaleZ', 'z']) assert.equal(visibleTransform(tree, el, k), on, k);
      assert.equal(visibleTransform(tree, el, 'rotate'), true);
      assert.match(el.attrs.rotateX!, /prop/);
      assert.match(el.attrs.position!, /235/);
      const info = (await run('element_params', { composition: 'film', element: 'card', t })) as ElementParams;
      assert.equal(info.depth?.projection, !on ? 'flat' : hidden || t >= 1 ? 'default-50mm' : 'camera');
      assert.equal(info.params.find((p) => p.name === 'rotateY')?.stops?.length, 2);
      const rows = ((await run('timeline_rows', { composition: 'film' })) as TimelineRows).rows;
      assert.equal(rows.find((r) => r.id === 'card')?.tsx?.depth, on ? 'in' : 'flat');
      const b = await tsxBoxesAt(dir, file, [t]);
      assert.ok('frames' in b, JSON.stringify(b));
      const card = b.frames[0]!.find((x) => x.id === 'card')!;
      assert.equal(card.flat, !on);
      assert.ok(card.quad.flat().every(Number.isFinite));
    };
    try {
      await check();
      for (let round = 0; round < 2; round++) {
        const actions = [...deck];
        while (actions.length) {
          const action = actions.splice(pick(actions.length), 1)[0]!;
          const before = read();
          const set = (attr: string, value: string, element = 'card') => run('set_tsx_attr', { path: file, element, attr, value });
          switch (action) {
            case 'toggle':
              on = !on;
              await set('threeD', '{' + on + '}');
              break;
            case 'hide':
              hidden = !hidden;
              await set('off', '{' + hidden + '}', 'cam');
              break;
            case 'pivot':
              await set('originZ', '{' + (pick(101) - 50) + '}');
              break;
            case 'link':
              await set('rotateX', '{t=>prop("rig","rotate") * ' + (pick(5) + 1) + '}');
              break;
            case 'keys':
              await set('rotateY', '{[{at:0,value:25},{at:2,value:' + (pick(30) + 40) + '}]}');
              break;
            case 'seek':
              t = pick(90) / 30;
              break;
            case 'reopen':
              await ctx.renderer.close();
              ctx = createContext(dir);
              break;
          }
          const after = read();
          if (before !== after) {
            await run('undo', {});
            assert.equal(read(), before);
            await run('redo', {});
            assert.equal(read(), after);
          }
          await check();
        }
      }
    } finally {
      await ctx.renderer.close();
    }
  });

test('an explicit plane without any Camera never projects a legacy sibling', async () => {
  const dir = tmpProject();
  const absolute = path.join(dir, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const src = initial
    .replace(/<Camera[^>]*\/>/, '')
    .replace('</Composition>', '<Rect id="legacy" x={360} y={240} w={100} h={100} z={50} rotateY={40} fill="#f5a524" /></Composition>');
  fs.writeFileSync(absolute, src);
  const ctx = createContext(dir);
  try {
    const read = async (element: string) => ((await registry.run('element_params', { composition: 'film', element }, ctx)) as ElementParams).depth;
    assert.equal((await read('card'))?.projection, 'default-50mm');
    assert.equal((await read('legacy'))?.reason, 'no-camera');
    const b = await tsxBoxesAt(dir, file, [0]);
    assert.ok('frames' in b);
    const box = (id: string) => b.frames[0]!.find((x) => x.id === id)!;
    assert.equal(box('card').flat, false);
    assert.deepEqual(box('legacy').quad, [
      [310, 190],
      [410, 190],
      [410, 290],
      [310, 290],
    ]);
    const rows = ((await registry.run('timeline_rows', { composition: 'film' }, ctx)) as TimelineRows).rows;
    assert.equal(rows.find((r) => r.id === 'legacy')?.tsx?.depth, 'flat');
    assert.equal(rows.find((r) => r.id === 'rig')?.tsx?.depth, undefined);
  } finally {
    await ctx.renderer.close();
  }
});
