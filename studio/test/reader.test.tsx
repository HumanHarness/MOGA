// Pictures of a project this device only views while it is edited on another (a live sync reader, hub/room.ts): no
// composer (a line says why), no 批注, no undo or redo; 只能看 in the preview's header and on the rail's cloud, and a
// refused edit said with the way to the plan. Light and dark. nsh test --target web test/reader.test.tsx,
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
    // the preview's header and the rail's cloud say it all along
    await app.waitFor('id:read-only-chip', { timeout: 20000 });
    expect(app.texts()).toContain('只能看');
    await app.wait(800);
    await app.screenshot(`../out/pr/reader-${colorScheme}.png`);
    // pressed: why, and the plan
    await app.press('id:read-only-chip');
    await app.waitFor('id:read-only-upgrade', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(`../out/pr/reader-why-${colorScheme}.png`);
    await app.press('id:read-only-chip');
    // an editing tool still shows: what it asks is refused, said once in the person's words, with the plan
    const row = app.shows('id:element-row-intro') ? 'id:element-row-intro' : 'id:element-row-rec';
    await app.rightClick(row);
    await app.waitFor('id:menu-delete', { timeout: 3000 });
    await app.press('id:menu-delete');
    await app.waitFor('id:notice-action', { timeout: 5000 });
    expect(app.texts()).toContain('升级');
    await app.wait(400);
    await app.screenshot(`../out/pr/reader-refused-${colorScheme}.png`);
  });
}
