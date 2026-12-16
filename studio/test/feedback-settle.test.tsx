// A person's feedback is marked handled and taken back from the card its icon on the play bar opens over the frame
// (a mark is a note too; here in the chip it shares with a comment). Handled and closed, it leaves the bar
// (docs/decisions/feedback.md#resolved-hidden; the 批注 panel keeps it, feedback-panel-settle.test.tsx).
// nsh test --target web test/feedback-settle.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const TEXT = '标题停太久，最后半秒画面是死的';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a bad mark is marked handled and opened again (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor('id:playbar-ticks', { timeout: 5000 });
    await app.press(await said(app, TEXT));
    await app.waitFor('id:said-card', { timeout: 5000 });
    // open: handled from the card, then taken back
    if (app.shows('id:reopen-note')) {
      await app.press('id:reopen-note');
      await app.waitFor('id:resolve-note', { timeout: 5000 });
    }
    await app.press('id:resolve-note');
    await app.waitFor('id:reopen-note', { timeout: 5000 });
    await app.screenshot(out(`feedback-settled-${colorScheme}`));
    await app.press('id:reopen-note');
    await app.waitFor('id:resolve-note', { timeout: 5000 });
    await app.screenshot(out(`feedback-settle-card-${colorScheme}`));
    // handled and closed: off the bar
    await app.press('id:resolve-note');
    await app.waitFor('id:reopen-note', { timeout: 5000 });
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });
    await app.waitUntil(() => !app.shows(`id:playbar-ticks >> label:${TEXT}`), { timeout: 3000 });
    await app.wait(300);
    expect(await said(app, TEXT, 600).catch(() => null)).toBe(null);
    // open again from the panel, so the demo stays as it was
    await app.press('id:rail-chat');
    await app.press('id:hub-feedback');
    await app.press('id:feedback-filter-resolved');
    await app.waitUntil(() => app.texts().some((t) => t === TEXT), { timeout: 3000 });
    await app.press('id:feedback-list >> id:feedback-reopen >> nth=0');
    await said(app, TEXT);
  }, 90000);
