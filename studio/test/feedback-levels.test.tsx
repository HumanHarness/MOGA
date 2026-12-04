// The feedback card says what a stretch is about in one chip on one line: a bare stretch names its time alone; several
// elements picked together name the elements too, all of them in the path the chip opens. nsh test --target web
// test/feedback-levels.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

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
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.pickMode': 'add' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // several elements picked together (the pick mode adds): the intro's headline and the action's button
    await pickOnFrame(app, SEEDED.headline);
    await pickOnFrame(app, SEEDED.cta);
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:card-path', { timeout: 5000 });
    expect(app.shows('id:card-path-open')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`levels-chip-${colorScheme}`));
    await app.press('id:card-path');
    expect(app.shows('id:level-layers')).toBe(true);
    expect(app.shows('id:feedback-elements')).toBe(true);
    expect(app.texts().some((t) => t.includes('headline'))).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`levels-elements-${colorScheme}`));
    await app.press('id:card-close');
    // a bare stretch: a moment, its end pulled out on the card
    await app.clear('id:clock');
    await app.type('id:clock', '2');
    await app.submit('id:clock');
    await app.keyboard.press('m');
    await app.waitFor('id:card-range', { timeout: 5000 });
    await app.drag('id:card-range-to', { x: 60 });
    await app.waitFor('id:level-range', { timeout: 3000 });
    expect(app.shows('id:level-layers')).toBe(false);
    // closed again: one line
    await app.press('id:card-path');
    expect(app.shows('id:card-path-open')).toBe(false);
    expect(app.shows('id:feedback-elements')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`levels-bare-${colorScheme}`));
  }, 60000);
