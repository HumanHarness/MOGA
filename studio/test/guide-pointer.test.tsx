// The guide's pointer is over everything, a dialog the demo opens included (新建合成).
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`guide pointer over the dialog (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.setup': 'done' },
    });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    await app.wait(2500);
    await app.waitFor('id:explore-open-sample', { timeout: 20000 });
    await app.press('id:explore-open-sample');
    await app.waitFor('id:guide-intro', { timeout: 20000 });
    await app.press('id:guide-start');
    await app.waitFor('id:format-name', { timeout: 20000 });
    await app.wait(900);
    await app.screenshot(out(`guide-pointer-dialog-${colorScheme}`));
  }, 90000);
