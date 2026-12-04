// 用量 in Settings: a period's cost and tokens, a stacked bar per day by model, every model's tokens by kind, each project's
// cost and models, the official prices and the latest calls. Serve with a MOGA home seeded by scripts/usage-seed.ts.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`usage: cost over time by model, tokens by kind, pricing (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1100,
      colorScheme,
      network: 'live',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-usage');
    await app.waitFor('id:usage-chart', { timeout: 10000 });
    await app.press('id:segment-4w');
    await app.wait(800);
    expect(app.shows('id:usage-models')).toBe(true);
    await app.screenshot(out(`usage-${colorScheme}`));
    // tokens instead of money, the same bars
    await app.press('id:segment-tokens');
    await app.wait(300);
    await app.screenshot(out(`usage-tokens-${colorScheme}`));
    // each project: the most recent first, the list filters as one types
    await app.scroll('id:settings', 700);
    await app.waitFor('id:usage-projects');
    expect(app.shows('id:usage-project-list')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`usage-projects-${colorScheme}`));
    await app.type('id:usage-project-filter', '品牌');
    await app.wait(300);
    await app.press('id:usage-project-row-品牌片 2027');
    await app.wait(300);
    expect(app.shows('id:usage-project-品牌片 2027')).toBe(true);
    await app.screenshot(out(`usage-projects-filter-${colorScheme}`));
    // cleared, the list keeps the chosen project though it is older than the latest few
    await app.clear('id:usage-project-filter');
    await app.wait(300);
    expect(app.shows('id:usage-project-row-品牌片 2027')).toBe(true);
    await app.screenshot(out(`usage-projects-chosen-${colorScheme}`));
    // the official prices: read only; a used model with none is listed first
    await app.press('id:segment-cost');
    await app.scroll('id:settings', 900);
    await app.waitFor('id:usage-prices');
    await app.wait(300);
    await app.screenshot(out(`usage-pricing-${colorScheme}`));
  }, 60000);
