// The monkey test (docs/decisions/render-graph.md, "Operations as states and actions"): random sequences of the
// operations in test/monkey/catalogue.ts, run through the real registry on the project in test/monkey/project.ts.
// After every operation the frame keys must be what a cold project computes for the same files, and the same files
// must always give the same keys (so undo and redo return the keys of the revision they restore). Keys equal to a
// cold project's can still both miss an input; test/monkey-pixels.test.ts checks them against rendered pixels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys } from '../core/frame-keyer.ts';
import { propsOf } from '../core/props.ts';
import type { Compiled } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { DOMAIN, KINDS, OPERATIONS } from './monkey/catalogue.ts';
import { monkeyProject, random } from './monkey/project.ts';

test('every prop of every kind the monkey acts on has values or says why not yet', () => {
  const missing = KINDS.flatMap((kind) =>
    propsOf(kind)
      .filter((p) => !(p in DOMAIN) && !(kind === 'composition' && p === 'hold'))
      .map((p) => `${kind}.${p}`),
  );
  assert.deepEqual(missing, []);
  for (const [prop, d] of Object.entries(DOMAIN))
    if ('by' in d)
      assert.ok(
        OPERATIONS.some((o) => o.name === d.by && o.on?.length),
        `${prop}: no operation ${d.by}`,
      );
    else if (!Array.isArray(d)) assert.ok((d as { later: string }).later.length > 8, prop);
});

for (const seed of [1, 2, 3]) {
  test(`monkey ${seed}: after each of 400 random operations, frame keys equal a cold project's, and the same files give the same keys`, async () => {
    // Keys read a video's file stamp, not its pixels: any bytes will do.
    const p = await monkeyProject(Buffer.from('not a video'));
    try {
      const r = random(seed);
      const keysOf = (c: Compiled) => {
        const ns = Array.from({ length: c.frames }, (_, n) => n);
        return { bake: ns.map(bakeFrameKeyer(c, 'light')), render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir }) };
      };
      const seen = new Map<string, string>();
      const tally: Record<string, number> = {};
      for (let i = 0; i < 400; i++) {
        const { operation, label } = await p.step(r, i);
        tally[`${operation.category}.${operation.name}`] = (tally[`${operation.category}.${operation.name}`] ?? 0) + 1;
        const warm = JSON.stringify(keysOf(p.ctx.project.compiled({ composition: 'film' })));
        forgetReusedFrameKeys();
        const cold = JSON.stringify(keysOf(createContext(p.dir).project.compiled({ composition: 'film' })));
        assert.equal(warm, cold, `${label}: kept keys differ from a cold project's`);
        // Warm the kept keys with this revision again, so the next operation reuses them.
        keysOf(p.ctx.project.compiled({ composition: 'film' }));
        const files = p.files();
        const before = seen.get(files);
        if (before !== undefined) assert.equal(cold, before, `${label}: the same files gave other keys`);
        seen.set(files, cold);
      }
      // Every category ran.
      for (const o of OPERATIONS)
        if (o.category !== 'history' || o.name === 'undo') assert.ok(tally[`${o.category}.${o.name}`], `${o.category}.${o.name} never ran`);
    } finally {
      p.remove();
    }
  });
}
