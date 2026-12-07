// A person's feedback is marked handled and taken back from the card its icon on the play bar opens over the frame
// (a mark is a note too; here in the chip it shares with a comment); it stays on the bar, quiet once handled.
// nsh test --target web test/feedback-settle.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const TEXT = '按钮按下的时候形状来回变形，看着很晃。';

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
    expect(await said(app, TEXT)).toBe(`id:tick-cluster-list >> label:${TEXT}`);
    await app.keyboard.press('Escape');
    await app.screenshot(out(`feedback-settled-${colorScheme}`));
    await app.press('id:reopen-note');
    await app.waitFor('id:resolve-note', { timeout: 5000 });
    await app.screenshot(out(`feedback-settle-card-${colorScheme}`));
  }, 90000);
