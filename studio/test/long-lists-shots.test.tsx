// Pictures of the long lists, light and dark: the library of 2000 pictures as cards scrolled to its middle, and the
// Marketplace of 2000 packages a few pages down. Against `node scripts/many-items.ts`:
//   cd studio && MOGA_SERVER=http://127.0.0.1:8836 PHASE=after nsh test --target web test/long-lists-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8836';
const PH = process.env.PHASE ?? 'after';
const out = (name: string) => `../out/long/${PH}-${name}.png`;
const STORAGE = {
  'moga.server': SERVER,
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.seen-version': '9.9.9',
  'moga.onboarded': '1',
  'moga.setup': 'done',
  'moga.library-view': 'grid',
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`long lists ${colorScheme}`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: STORAGE, platform: 'macos' });
    await app.waitFor('id:rail-library', { timeout: 60000 });
    await app.press('id:rail-library');
    await app.waitFor('id:card-media-media/p0001.png', { timeout: 120000 });
    await app.scroll('id:browser', 20000);
    await app.wait(3000);
    await app.screenshot(out(`library-${colorScheme}`));
    await app.press('id:rail-market');
    await app.waitFor('id:online-@many/card-0001', { timeout: 60000 });
    for (let k = 0; k < 4; k++) {
      await app.scroll('id:market-list', 3000);
      await app.wait(800);
    }
    await app.wait(2000);
    await app.screenshot(out(`market-${colorScheme}`));
  }, 600000);
