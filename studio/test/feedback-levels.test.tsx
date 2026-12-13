// The selection toolbar says what a stretch is about: a bare stretch is the film's (its one chip), its time on the range
// bar; several elements picked together are its 已选 cards, never named again in a chip. nsh test --target web test/feedback-levels.test.tsx, against a freshly seeded
// demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED, quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a bare stretch and one with elements read apart (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // several elements picked together (a click adds): the intro's headline and the action's button; the
    // toolbar's 已选 cards name them, no chip does again
    await pickOnFrame(app, SEEDED.headline);
    await pickOnFrame(app, SEEDED.cta);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await openWords(app, 3000);
    await app.waitFor('id:toolbar-picked', { timeout: 3000 });
    await app.waitFor('id:toolbar-cards', { timeout: 3000 });
    expect(app.shows('id:level-layers')).toBe(false);
    expect(app.texts().some((t) => t.includes('headline'))).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`levels-elements-${colorScheme}`));
    await app.press('id:toolbar-close');
    // a bare stretch: a moment, its end pulled out on the toolbar
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '2');
    await app.submit('id:clock');
    await app.keyboard.press('c');
    await app.waitFor('id:toolbar-range', { timeout: 5000 });
    await app.press('id:toolbar-range-add-end');
    await app.drag('id:toolbar-range-to', { x: 60 });
    await app.waitFor('id:level-composition', { timeout: 3000 });
    expect(app.shows('id:level-layers')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`levels-bare-${colorScheme}`));
  }, 60000);
