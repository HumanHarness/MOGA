// An error MOGA gave a code is said in the Studio's language (issue 1821, features/error-words.ts), on the web target:
// renaming a composition to a name another composition has, in Chinese, says 已经有名为“space”的合成了, not the message
// an agent reads; that message still goes with the error when it is copied. Pictures land in
// out/studio-nsh/error-words-*.png.
// Against a running `moga serve` on its default port whose project has compositions props and space.
// nsh test --target web test/error-words.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a name taken is said in Chinese, its message kept for the report (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:rail-library', { timeout: 30000 });
    await app.press('id:rail-library');
    await app.waitFor('id:item-composition-props', { timeout: 10000 });
    await app.rightClick('id:item-composition-props');
    await app.waitFor('id:menu-rename-composition-props', { timeout: 3000 });
    await app.press('id:menu-rename-composition-props');
    await app.waitFor('id:ask-name', { timeout: 5000 });
    await app.clear('id:ask-name');
    await app.type('id:ask-name', 'space');
    await app.press('id:ask-first-yes');
    await app.waitFor('id:error-notice', { timeout: 10000 });
    expect(app.shows('text:已经有名为“space”的合成了')).toBe(true);
    expect(app.texts().some((t) => t.includes('there is already'))).toBe(false);
    await app.screenshot(out(`error-words-${colorScheme}`));
    await app.press('id:error-notice-copy');
    await app.waitFor('id:error-notice-copy >> text:已复制', { timeout: 3000 });
    const report = app.clipboard() ?? '';
    expect(report.startsWith('已经有名为“space”的合成了')).toBe(true);
    expect(report.includes('there is already a composition "space"')).toBe(true);
    await app.press('id:error-notice-close');
  });
