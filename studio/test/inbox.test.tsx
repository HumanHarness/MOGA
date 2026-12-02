// What agents changed waits for a look in a side panel beside the preview, an agent outside MOGA (Claude Code over MCP)
// too: a row per element opens it before and after, keeping one goes on to the next one waiting, and a step in the
// history opens the same way.
// nsh test --target web test/inbox.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`changes waiting for a look, from any agent (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:review-chip', { timeout: 15000 });
    await app.wait(2000);
    // what waits for a look, counted in the preview's toolbar; the chip opens the side panel, one row per element
    await app.press('id:review-chip');
    await app.waitFor('id:review-side', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`inbox-${colorScheme}`));
    // Claude Code's batch over MCP: its first element, before and after, the panel still beside it
    await app.press('id:review-unit-c:teaser/intro/headline');
    await app.waitFor('id:compare', { timeout: 10000 });
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`inbox-compare-${colorScheme}`));
    // on to the next element waiting without deciding (each theme starts from the same demo): the subtitle
    await app.press('id:compare-next');
    await app.wait(2500);
    await app.screenshot(out(`inbox-next-${colorScheme}`));
    // a step in the history opens before and after at once, and says it waits for a look
    await app.press('label:历史');
    await app.waitFor('id:history', { timeout: 10000 });
    await app.press('text:副标题往下挪');
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`inbox-history-${colorScheme}`));
    // in the step, each element it changed: pressing one compares that element alone
    await app.press('id:version-unit-c:teaser/intro/sub');
    await app.wait(2500);
    await app.screenshot(out(`inbox-history-element-${colorScheme}`));
  }, 90000);
}
