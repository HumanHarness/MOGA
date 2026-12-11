// The monkey test (docs/decisions/render-graph.md, "Operations as states and actions"): random sequences of the
// operations in test/monkey/catalogue.ts, run through the real registry on a film with a shape, a text and a nested
// composition. After every operation the frame keys must be what a cold project computes for the same files, and the
// same files must always give the same keys (so undo and redo return the keys of the revision they restore).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys } from '../core/frame-keyer.ts';
import { propsOf } from '../core/props.ts';
import type { Doc } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { registry } from '../ops/registry.ts';
import { DOMAIN, KINDS, OPERATIONS, nextStep, type Rand, type State } from './monkey/catalogue.ts';

function random(seed: number): Rand {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

test('every prop of every kind the monkey acts on has values or says why not yet', () => {
  const missing = KINDS.flatMap((kind) =>
    propsOf(kind)
      .filter((p) => !(p in DOMAIN) && !(kind === 'composition' && p === 'hold'))
      .map((p) => `${kind}.${p}`),
  );
  assert.deepEqual(missing, []);
  for (const [prop, d] of Object.entries(DOMAIN)) if (!Array.isArray(d)) assert.ok((d as { later: string }).later.length > 8, prop);
});

const meta = { width: 96, height: 64, fps: 4, duration: 3, background: '#ffffff' };
const child: Doc = {
  version: 2,
  meta: { ...meta, duration: 4, background: 'transparent' },
  elements: [
    { id: 'dot', type: 'shape', props: { x: 20, y: 20, w: 8, h: 8, fill: '#ff0000' }, anim: [{ prop: 'x', at: 0, from: 10, to: 80, ease: 'linear', dur: 4 }] },
    { id: 'word', type: 'text', start: 1, end: 3, props: { x: 40, y: 40, text: 'A', fontSize: 10, color: '#000000' } },
  ],
};
const film: Doc = {
  version: 2,
  meta,
  elements: [
    { id: 'box', type: 'shape', props: { x: 32, y: 32, w: 20, h: 12, fill: '#ffc600' } },
    { id: 'label', type: 'text', start: 0.5, end: 2.5, props: { x: 48, y: 50, text: 'Hi', fontSize: 12, color: '#000000' } },
    { id: 'inner', type: 'composition', start: 0, end: 2, props: { composition: 'child', x: 60, y: 30, w: 48, h: 32, in: 1 } },
    { id: 'clip', type: 'video', start: 1, end: 3, props: { src: '/media/clip.mp4', x: 20, y: 44, w: 32, h: 18, in: 0.5 } },
  ],
};

for (const seed of [1, 2, 3]) {
  test(`monkey ${seed}: after each of 400 random operations, frame keys equal a cold project's, and the same files give the same keys`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-'));
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'monkey' }));
    fs.mkdirSync(path.join(dir, 'compositions'));
    // Keys read a video's file stamp, not its pixels: any bytes will do until the pixel oracle.
    fs.mkdirSync(path.join(dir, 'media'));
    fs.writeFileSync(path.join(dir, 'media', 'clip.mp4'), 'not a video');
    const ctx = createContext(dir);
    try {
      await registry.run('put_composition', { name: 'child', composition: child }, ctx);
      await registry.run('put_composition', { name: 'film', composition: film }, ctx);
      const r = random(seed);
      const read = (name: string) => fs.readFileSync(path.join(dir, 'compositions', name + '.json'), 'utf8');
      const keysOf = (c: ReturnType<typeof ctx.project.compiled>) => {
        const ns = Array.from({ length: c.frames }, (_, n) => n);
        return { bake: ns.map(bakeFrameKeyer(c, 'light')), render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir }) };
      };
      const seen = new Map<string, string>();
      // Monkey changes on the undo stack, and undone ones that redo can put back.
      let undoable = 0,
        redoable = 0;
      const tally: Record<string, number> = {};
      for (let i = 0; i < 400; i++) {
        const s: State = { docs: { film: JSON.parse(read('film')), child: JSON.parse(read('child')) }, undoable, redoable };
        const { operation, element, step } = nextStep(s, r);
        const label = `step ${i} ${operation.category}.${operation.name}${element ? ' on ' + element.id : ''}: ${JSON.stringify(step.input)}`;
        try {
          await registry.run(step.op, step.input, ctx);
        } catch (e) {
          assert.fail(`${label} was refused: ${(e as Error).message}`);
        }
        tally[`${operation.category}.${operation.name}`] = (tally[`${operation.category}.${operation.name}`] ?? 0) + 1;
        if (operation.name === 'undo') {
          undoable--;
          redoable++;
        } else if (operation.name === 'redo') {
          undoable++;
          redoable--;
        } else {
          undoable++;
          redoable = 0;
        }

        const warm = JSON.stringify(keysOf(ctx.project.compiled({ composition: 'film' })));
        forgetReusedFrameKeys();
        const cold = JSON.stringify(keysOf(createContext(dir).project.compiled({ composition: 'film' })));
        assert.equal(warm, cold, `${label}: kept keys differ from a cold project's`);
        // Warm the kept keys with this revision again, so the next operation reuses them.
        keysOf(ctx.project.compiled({ composition: 'film' }));
        const files = read('film') + '\0' + read('child');
        const before = seen.get(files);
        if (before !== undefined) assert.equal(cold, before, `${label}: the same files gave other keys`);
        seen.set(files, cold);
      }
      // Every category ran.
      for (const o of OPERATIONS)
        if (o.category !== 'history' || o.name === 'undo') assert.ok(tally[`${o.category}.${o.name}`], `${o.category}.${o.name} never ran`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
