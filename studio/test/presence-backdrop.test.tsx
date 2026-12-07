// PROTOTYPE backdrop for the presence prototype: the Studio as it is, light and dark, plus an element picked.
import { open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';
const ZH = JSON.stringify({ ui: 'zh-CN' });
for (const colorScheme of ['light', 'dark'] as const) {
  test(`backdrop ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(9000);
    await app.screenshot(`/tmp/proto/plain-${colorScheme}.png`);
    await pickOnFrame(app, SEEDED.cta);
    await app.wait(1200);
    await app.screenshot(`/tmp/proto/pick-${colorScheme}.png`);
  });
}
