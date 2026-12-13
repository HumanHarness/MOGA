// Every note waits in the batch handed to an agent at once (hand-feedback.tsx), the chat on the rail or not: the
// selection toolbar keeps it on a plain 批注 button, with no menu of modes.
// nsh test --target web test/toolbar-no-chat.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const chat of [false, true])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the toolbar only keeps notes, chat ${chat ? 'on' : 'off'} the rail (${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        locale: 'zh-CN',
        storage: {
          'moga.ask-analytics': 'off',
          'moga.settings': ZH,
          'moga.launcher': 'off',
          ...(chat ? {} : { 'moga.rail-hidden': JSON.stringify(['chat']) }),
          'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }),
        },
      });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await quiet(app);
      await app.keyboard.press('c');
      await openWords(app);
      await app.waitFor('id:toolbar-send', { timeout: 5000 });
      expect(app.shows('id:toolbar-send-mode')).toBe(false);
      await app.wait(300);
      await app.screenshot(out(`toolbar-${chat ? 'chat' : 'no-chat'}-${colorScheme}`));
    }, 60000);
