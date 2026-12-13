// A region circled on the frame and stretched over time: what is in it on any frame of the stretch goes with it, the
// region stays drawn while the playhead is inside the stretch, and on the frame shown what is in it now is outlined.
// nsh test --target web test/region-span.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a circled region stretched over time takes in every element it covers (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '0.6');
    await app.submit('id:clock');
    await app.wait(300);
    await app.drag('id:inspector', { x: 160, y: 90 });
    await openWords(app);
    await app.waitFor('id:toolbar-range', { timeout: 5000 });
    await app.wait(500);
    // at the start, the region holds the title, nothing of the cards
    expect(app.shows('id:picked-region')).toBe(true);
    expect(app.shows('id:region-now-card3')).toBe(false);
    // the end some three seconds on: the cards of the next scene come through the region; on that frame they are outlined,
    // the region still drawn
    // the toolbar's bar spans the stretch and as much again either side: pulled out a few times to reach the next scene
    await app.press('id:toolbar-range-add-end');
    for (let i = 0; i < 5 && !app.shows('id:region-now-card3'); i++) {
      await app.drag('id:toolbar-range-to', { x: 100 });
      await app.wait(600);
    }
    await app.waitFor('id:region-now-card3', { timeout: 5000 });
    expect(app.shows('id:picked-region')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`region-span-${colorScheme}`));
  }, 60000);
