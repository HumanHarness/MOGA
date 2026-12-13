// Exercise drafts only. No write is made to the project the Studio is connected to.
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`attach, preserve and remove a demonstration in a draft (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.keyboard.press('c');
    // the selection toolbar takes it at once, its words ready; its chip says what it is about: this film (the frame is
    // the range bar's)
    await openWords(app, 5000);
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    await openWords(app, 3000);
    await app.waitFor('id:toolbar-picked', { timeout: 3000 });
    expect(app.shows('id:level-composition')).toBe(true);
    expect(app.shows('id:toolbar-range')).toBe(true);
    await app.wait(400);
    const shot = (step: string) => app.screenshot(out(`demonstration-${colorScheme}-${step}`));
    await shot('toolbar');
    await app.press('id:demo-open');
    await app.waitFor('id:demo-pad', { timeout: 3000 });
    await app.wait(300);
    await shot('pad');
    await app.drag('id:demo-pad', { x: 120, y: -56 });
    await app.wait(200);
    await shot('drawn');
    await app.press('id:demo-play');
    await app.press('id:demo-attach');
    await app.waitUntil(() => !app.shows('id:demo-pad'), { timeout: 3000 });
    await app.press('id:demo-open');
    await app.waitFor('id:demo-remove', { timeout: 3000 });
    await app.press('id:demo-mode-rhythm');
    for (const delay of [200, 400, 170, 200]) {
      await app.press('id:demo-tap');
      await app.wait(delay);
    }
    await shot('rhythm');
    await app.press('id:demo-cancel');
    await app.waitUntil(() => !app.shows('id:demo-pad'), { timeout: 3000 });
    await app.press('id:demo-open');
    await app.waitFor('id:demo-remove', { timeout: 3000 });
    expect(app.shows('id:demo-tap')).toBe(false);
    await app.press('id:demo-remove');
    await app.waitUntil(() => !app.shows('id:demo-pad'), { timeout: 3000 });
    await app.press('id:demo-open');
    await app.waitFor('id:demo-pad', { timeout: 3000 });
    expect(app.shows('id:demo-remove')).toBe(false);
    await app.press('id:demo-cancel');
  }, 90000);
