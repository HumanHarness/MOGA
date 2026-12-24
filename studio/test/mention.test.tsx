// The @ list: each piece of feedback on two lines, where it sits (the file and its time, then project › scene ›
// element) and what was said. nsh test --target web test/mention.test.tsx, against the seeded demo.
import { test } from 'nsh/test';
import { open, THEMES } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`@ shows where feedback sits (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.waitFor('id:composer', { timeout: 15000 });
    await app.wait(1500);
    await app.type('id:composer', '@反');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`mention-${colorScheme}`));
    // the arrows move the highlight down the list, and the list scrolls to keep it in sight
    for (let i = 0; i < 12; i++) await app.keyboard.press('down');
    await app.wait(400);
    await app.screenshot(out(`mention-scrolled-${colorScheme}`));
    await app.clear('id:composer');
  }, 60000);
