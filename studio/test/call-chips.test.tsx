// Under each call of a reply, what it worked on as chips in their kind's colour (its composition, at the moment a look
// asked for), and the elements it touched: one it read or changed shows
// that element in the preview (its composition's tab, the element picked); one it removed is muted and cannot be
// pressed. Against `moga serve` with the seeded project (node scripts/studio-seed.ts):
// nsh test --target web test/call-chips.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const opened = async (colorScheme: 'light' | 'dark') => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:messages', { timeout: 20000 });
  await app.press('id:sessions');
  await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
  await app.waitFor('id:messages', { timeout: 15000 });
  return app;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`call element chips ${colorScheme}`, async () => {
    const app = await opened(colorScheme);
    await app.waitFor('id:reply-work');
    // a finished reply's steps are folded: open them
    await app.press('id:reply-work-toggle >> nth=0');
    // a chip per kind of touch: the button looked at and changed, the sticker removed; and the composition each call
    // worked on, at the moment the look asked for
    await app.waitFor('id:tool-call-elements');
    await app.waitFor('id:tool-call-item-composition-teaser-6.2 >> nth=1', { timeout: 10000 });
    await app.waitFor('id:tool-call-element-read-cta', { timeout: 10000 });
    await app.waitFor('id:tool-call-element-edited-cta');
    await app.waitFor('id:tool-call-element-removed-sticker');
    expect(app.shows('label:删除了 sticker')).toBe(true);
    // up to the reply's calls (the conversation opens at its end)
    await app.scroll('id:messages', -4000);
    await app.wait(1000);
    await app.screenshot(out(`call-chips-${colorScheme}`));
    // the removed one is not a button: it cannot be pressed
    const pressed = await app.press('id:tool-call-element-removed-sticker').then(
      () => true,
      () => false,
    );
    expect(pressed).toBe(false);
    expect(app.shows('id:selection-toolbar')).toBe(false);
    // pressed, the button's chip opens its composition in the preview and picks it
    await app.press('id:tool-call-element-edited-cta');
    await app.waitFor('id:tab-composition-teaser', { timeout: 10000 });
    await openWords(app, 10000);
    await app.waitFor('id:selection-toolbar', { timeout: 10000 });
    await app.wait(1000);
    await app.screenshot(out(`call-chips-picked-${colorScheme}`));
    // the look's moment (the mark before it is at 6.2 s too): its composition at 6.2 s
    await app.press('id:tool-call-item-composition-teaser-6.2 >> nth=1');
    await app.waitFor('text:0:06.20', { timeout: 10000 });
  }, 90000);
