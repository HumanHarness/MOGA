// A phone opening MOGA: the start screen (the projects, the sample, a new one) at a phone's size, then into a project.
// nsh test --target web test/phone-start.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on 8790.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/phone/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a phone: the start screen (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 393,
      height: 852,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.phone': 'on' },
    });
    await app.waitFor('id:launcher-scroll', { timeout: 20000 });
    await app.wait(3000);
    await app.screenshot(out(`start-${colorScheme}`));
  }, 120000);
