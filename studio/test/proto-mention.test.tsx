// PROTOTYPE (throwaway): pictures of @ in the feedback card through the search. nsh test --target web test/proto-mention.test.tsx
import { open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/proto-mention/${name}.png`;
const variants = (process.env.PROTO_VARIANTS ?? 'A,B,C').split(',');
const schemes = (process.env.PROTO_SCHEMES ?? 'light,dark').split(',') as ('light' | 'dark')[];

for (const colorScheme of schemes)
  for (const v of variants)
    test(`@ ${v} ${colorScheme}`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.proto-mention': v },
      });
      await app.waitFor('id:stage-ready', { timeout: 30000 });
      await pickOnFrame(app, SEEDED.cta);
      await app.waitFor('id:toolbar-draft', { timeout: 5000 });
      await app.type('id:toolbar-draft', '入场节奏参考 @');
      await app.wait(v === 'now' ? 1200 : 7000);
      await app.screenshot(out(`${v}-1-open-${colorScheme}`));
      if (v !== 'now') {
        await app.type(v === 'A' ? 'id:palette-input' : v === 'C' ? 'id:pick-input' : 'id:toolbar-draft', 'c');
        await app.wait(4000);
        await app.screenshot(out(`${v}-2-typed-${colorScheme}`));
        await app.keyboard.press('tab');
        await app.keyboard.press(v === 'A' ? 'right' : 'down');
        await app.keyboard.press('tab');
        await app.wait(600);
        await app.screenshot(out(`${v}-3-picked-${colorScheme}`));
        await app.keyboard.press('enter');
        await app.wait(900);
        await app.screenshot(out(`${v}-4-done-${colorScheme}`));
      }
    });
