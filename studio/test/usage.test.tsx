// 用量 in Settings: a period's cost and tokens, a stacked bar per day by model, every model's tokens by kind, the price
// table (a price edited in place) and the latest calls. Serve with a MOGA home seeded by scripts/usage-seed.ts.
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
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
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
    // the price table: a used model with no price is listed first, to fill in
    await app.press('id:segment-cost');
    await app.waitFor('id:price-edit-kimi-k3');
    await app.scrollTo?.('id:usage-prices');
    await app.press('id:price-edit-kimi-k3');
    await app.waitFor('id:price-input');
    await app.wait(300);
    await app.screenshot(out(`usage-pricing-${colorScheme}`));
  }, 60000);
