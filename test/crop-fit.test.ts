// The Studio's crop rectangle places the nested picture as the renderer does: its copy of the fit (studio/features/
// crop-fit.ts) gives the same answer as core/fit.ts for every fit, with and without a crop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitNested } from '../core/fit.ts';
import { fitOf } from '../studio/features/crop-fit.ts';

test("the Studio's fit is the renderer's", () => {
  const crops = [undefined, { x: 100, y: 0, w: 100, h: 100 }, { x: 150, y: 20, w: 100, h: 30 }, { x: 300, y: 0, w: 5, h: 5 }];
  for (const fit of ['contain', 'cover', 'fill'])
    for (const crop of crops)
      for (const [bw, bh] of [
        [100, 100],
        [320, 90],
        [40, 400],
      ]) {
        const p = { fit, ...(crop ? { crop } : {}) };
        assert.deepEqual(fitOf(p, bw, bh, 200, 100), fitNested(p, bw, bh, 200, 100), JSON.stringify({ p, bw, bh }));
      }
});
