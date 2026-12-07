// Pictures of a project this device only views while it is edited on another (a live sync reader, hub/room.ts): no
// composer (a line says why), no 批注, no undo or redo. Light and dark. nsh test --target web test/reader.test.tsx,
// against a `moga serve` whose project's live copy its room made a reader.
import { expect, open, test } from 'nsh/test';
const ZH = JSON.stringify({ ui: 'zh-CN' });
for (const colorScheme of ['light', 'dark'] as const) {
  test(`reader ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.waitFor('id:composer-view-only', { timeout: 20000 });
    expect(app.shows('id:comment-frame')).toBe(false);
    expect(app.shows('id:playbar-undo')).toBe(false);
    await app.wait(800);
    await app.screenshot(`../out/pr/reader-${colorScheme}.png`);
  });
}
