// In a reply, what the agent cites (agent/ref-material.ts CITING) shows as chips in its line: the element it changed, and the
// version that change made. Pressed, the version opens before and after in the compare tab; the element is picked in its
// composition's tab. Against `moga serve` with the seeded project (node scripts/studio-seed.ts):
// nsh test --target web test/reply-mentions.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`reply mentions ${colorScheme}`, async () => {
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
    await app.waitFor('id:reply-mention-element', { timeout: 15000 });
    await app.waitFor('id:reply-mention-commit');
    // the version by the words the history gives it
    await app.waitFor('text:按下只缩放 0.96，圆角不变', { timeout: 10000 });
    // up to the answer, over the list of what it changed (the conversation opens at its end)
    await app.scroll('id:messages', -600);
    await app.wait(1000);
    await app.screenshot(out(`reply-mentions-${colorScheme}`));
    // pressed, the version opens before and after
    await app.press('id:reply-mention-commit');
    await app.waitFor('id:compare-labels', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`reply-mentions-compare-${colorScheme}`));
    // and the element is picked in its composition
    await app.press('id:reply-mention-element');
    await openWords(app, 10000);
    await app.waitFor('id:selection-toolbar', { timeout: 10000 });
    await openWords(app);
    expect(app.shows('id:selection-toolbar')).toBe(true);
  }, 90000);
