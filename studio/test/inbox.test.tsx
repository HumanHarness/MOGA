// What an agent outside MOGA changed (Claude Code over MCP) waits for a look in History as one version: kept or taken
// back whole from its row, never element by element.
// nsh test --target web test/inbox.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
// Claude Code's step over MCP
const STEP = '标题往上挪一点，给副标题留气口';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a version waiting for a look, from any agent, taken back whole (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 5000 });
    // the step waits: its row carries keep and take back, the per-element list and the header's review chip are gone
    await app.waitFor('label:撤回这个版本', { timeout: 15000 });
    expect(app.shows('id:review-chip')).toBe(false);
    await app.press(`id:history >> text:${STEP}`);
    await app.waitFor(`id:history-looking >> text:${STEP}`, { timeout: 10000 });
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`inbox-${colorScheme}`));
    // taken back whole: nothing waits any more
    await app.press('label:撤回这个版本');
    await app.waitUntil(() => !app.shows('label:撤回这个版本'), { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`inbox-rejected-${colorScheme}`));
  }, 90000);
}
