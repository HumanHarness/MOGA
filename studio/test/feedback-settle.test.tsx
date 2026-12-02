// A person's feedback can be marked handled and taken back: from its row in the feedback panel, and from its chip on
// the timeline (a mark opens its card). Handled marks leave the timeline's feedback lane unless shown.
// nsh test --target web test/feedback-settle.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const TEXT = '按钮按下的时候形状来回变形，看着很晃。';
const ROW = `id:comments >> label:不好：${TEXT}`;
const CHIP = `label:反例：${TEXT}`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a bad mark is marked handled and opened again (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-comments');
    await app.waitFor(ROW, { timeout: 5000 });
    expect(app.shows(CHIP)).toBe(true);
    // from its row: handled, it leaves the open list and the timeline's lane
    await app.press(`${ROW} >> label:标为已处理`);
    await app.waitUntil(() => !app.shows(ROW) && !app.shows(CHIP), { timeout: 5000 });
    await app.screenshot(out(`feedback-settled-${colorScheme}`));
    // shown again on the lane, faded; its chip opens its card, which takes it back
    await app.press('id:show-resolved');
    await app.waitFor(CHIP, { timeout: 3000 });
    await app.press(CHIP);
    await app.waitFor('id:reopen-note', { timeout: 3000 });
    await app.screenshot(out(`feedback-settle-card-${colorScheme}`));
    await app.press('id:reopen-note');
    await app.waitFor('id:resolve-note', { timeout: 5000 });
    await app.press('id:show-resolved');
    await app.waitFor(ROW, { timeout: 5000 });
    expect(app.shows(CHIP)).toBe(true);
  }, 90000);
