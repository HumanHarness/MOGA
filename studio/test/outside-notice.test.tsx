// A file changed outside MOGA that does not parse, and a lock git left behind: the window says each once, with a way on.
// Against a running `moga serve` on a project whose compositions/half.tsx is cut short, or (OUTSIDE=lock) with a
// .git/index.lock and a file changed since:
// nsh test --target web test/outside-notice.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`outside notice ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.waitFor('id:notice-text', { timeout: 20000 });
    await app.wait(800);
    await app.screenshot(`../out/studio-nsh/outside-notice-${colorScheme}.png`);
    if (colorScheme === 'light') await app.press('id:notice-close');
    // taken back, the file is whole again
    else await app.press('id:notice-action');
    await app.waitUntil(async () => !(await app.shows('id:notice-text')), { timeout: 8000 });
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/outside-notice-after-${colorScheme}.png`);
  });
}
