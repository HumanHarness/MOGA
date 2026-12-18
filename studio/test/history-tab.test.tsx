import { openHistoryMenu } from './place';
// Compare is a mode of the composition's own tab, not a tab of its own: a change opened from the history or from the
// chat shows before and after in the tab of the composition it changed, and opens no new tab. Another change takes the
// place of the one shown; the compare bar's ✕ takes the tab back to itself.
// nsh test --target web test/history-tab.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts --plain).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// two of the demo's steps in the composition's history
const A = '标题往上挪一点，给副标题留气口';
const B = '结尾 logo 放大到 260，看得清';
const TEASER = 'id:tab-handle-composition-teaser';

for (const colorScheme of ['light', 'dark'] as const)
  test(`changes open in the composition's tab, in compare mode (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(2000);
    await openHistoryMenu(app);
    await app.waitFor('id:history-popup', { timeout: 10000 });

    await app.press(`id:history-popup >> text:${A}`);
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(1500);
    // no tab of its own: the composition's tab compares
    expect(app.count(TEASER)).toBe(1);
    expect(app.shows('id:diff-close')).toBe(true);

    // another step: the same tab, the other change
    await app.press(`id:history-popup >> text:${B}`);
    await app.wait(1500);
    expect(app.count(TEASER)).toBe(1);
    expect(app.shows('id:stage-before')).toBe(true);
    await app.keyboard.press('Escape');
    await app.wait(500);
    await app.screenshot(out(`history-tab-${colorScheme}`));

    // ✕: the tab back to itself
    await app.press('id:diff-close');
    await app.wait(800);
    expect(app.shows('id:stage-before')).toBe(false);
    expect(app.shows(TEASER)).toBe(true);
  }, 90000);
