// On a touch screen (no hover), a finger held on the selection toolbar's empty surface raises it to a higher elevation,
// a drag carries it, and lifting the finger lets it settle; a tap there moves nothing. The pointer's way (hover, a drag
// from a label, drags on controls): toolbar-drag.test.tsx (web target).
// Headless, touches at a point (NSH's headless iOS opens the phone layout, which has no toolbar: a desktop window
// with a finger is the iPad's case here): nsh test test/toolbar-press.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
/** A point on the toolbar's own padding: the surface, no control. */
const EDGE = { x: 6, y: 6 };

for (const colorScheme of ['light', 'dark'] as const)
  test(`a finger on the toolbar's surface raises and moves it (${colorScheme})`, async () => {
    const app = await open('./elements-entry.tsx', {
      width: 1180,
      height: 820,
      colorScheme,
      network: 'live',
      platform: 'macos',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 240 }) },
    });
    await app.waitFor('id:stage-frame', { timeout: 20000 });
    await app.keyboard.press('f6');
    try {
      await app.waitFor('id:element-row-demo-card', { timeout: 15000 });
      // the row's press picks it (the list's rows settle first: a press while they load can be taken for a sweep)
      await app.wait(1500);
      for (let i = 0; i < 3 && !app.shows('id:toolbar-ground'); i++) {
        await app.press('id:element-row-demo-card');
        await app.waitUntil(() => app.shows('id:toolbar-ground'), { timeout: 3000 }).catch(() => {});
      }
      await app.waitFor('id:toolbar-ground', { timeout: 3000 });
      await app.wait(500);
      const bar = () => app.layout('id:selection-toolbar')!;
      expect(app.shows('id:toolbar-ground-raised')).toBe(false);

      // a tap: nothing moves, and nothing stays raised
      const start = bar();
      await app.touch([{ id: 1, actions: [{ type: 'down', target: 'id:toolbar-ground', position: EDGE }, { type: 'up' }] }]);
      await app.wait(300);
      expect(bar()).toEqual(start);
      expect(app.shows('id:toolbar-ground-raised')).toBe(false);
      await openWords(app);
      expect(app.shows('id:selection-toolbar')).toBe(true);

      // held: raised; dragged: it follows; lifted: it settles where it was let go
      await app.touch([
        {
          id: 1,
          actions: [
            { type: 'down', target: 'id:toolbar-ground', position: EDGE },
            { type: 'pause', duration: 150 },
          ],
        },
      ]);
      expect(app.shows('id:toolbar-ground-raised')).toBe(true);
      await app.touch([
        {
          id: 1,
          actions: [
            { type: 'move', position: { x: EDGE.x - 30, y: EDGE.y - 20 } },
            { type: 'move', position: { x: EDGE.x - 60, y: EDGE.y - 40 } },
            { type: 'up' },
          ],
        },
      ]);
      await app.wait(300);
      expect(app.shows('id:toolbar-ground-raised')).toBe(false);
      const moved = bar();
      expect(moved.x).toBe(start.x - 60);
      expect(moved.y).toBe(start.y - 40);
    } finally {
      await app.keyboard.press('escape');
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 60000);
