// Usage analytics, asked once: the question on first launch, then its switch in Settings › Diagnostics. Serve with a
// fresh MOGA home and a key, so the question shows: MOGA_HOME=$(mktemp -d) MOGA_POSTHOG_KEY=phc_test moga serve.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`analytics: asked on first launch, then a switch in diagnostics (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      // no "what's new" in the way: this version was seen already
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.seen-version': '99.0.0', 'moga.onboarded': '1' },
    });
    await app.waitFor('id:consent-dialog', { timeout: 30000 });
    await app.wait(600);
    await app.screenshot(out(`consent-${colorScheme}`));
    // a no: nothing is sent, and the switch in Settings shows it off
    await app.press('id:consent-no');
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-diagnostics');
    await app.waitFor('id:diagnostics-analytics-card', { timeout: 10000 });
    expect(app.shows('id:consent-dialog')).toBe(false);
    await app.wait(600);
    await app.screenshot(out(`consent-settings-${colorScheme}`));
  });
