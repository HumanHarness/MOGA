// The selection toolbar: a tag picked, apart from the ones offered, shows in the primary colour.
// nsh test --target web test/feedback-tag.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a tag picked on the selection toolbar is primary (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // C comments on the frame at the playhead: the selection toolbar takes it; a pause over it opens its tags
    await app.keyboard.press('c');
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    await app.hover('id:toolbar-grip');
    await app.waitFor('id:selection-toolbar-more', { timeout: 3000 });
    // apart from the ones offered, a tag picked is in the primary colour
    await app.press('id:create-open');
    await app.type('id:create-input', '弹性动效');
    await app.press('id:create-submit');
    await app.waitFor('id:tagged-弹性动效', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`fh-tag-${colorScheme}`));
  }, 60000);
}
