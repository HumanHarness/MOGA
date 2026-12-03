// 反馈与历史: every comment and good / bad mark, each heading the changes made for it, and the changes made for
// no feedback, in one list; the header's icon switches between this tab's changes and the whole project's. A row opens its comment on
// the timeline.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`feedback and history panel ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-history');
    await app.waitFor('id:history');
    await app.waitFor('id:history >> label:批注：标题停太久，最后半秒画面是死的，提前接下一个动作');
    await app.screenshot(out(`feedback-history-${colorScheme}`));
    // one list, no filters: feedback heads the changes made for it; the header's icon lists the whole project's changes too
    expect(app.shows('id:history >> label:批注：标题出现太慢')).toBe(true);
    await app.press('id:history-scope');
    await app.wait(300);
    expect(app.shows('id:history >> label:批注：标题出现太慢')).toBe(true);
    await app.screenshot(out(`feedback-history-threads-${colorScheme}`));
    await app.press('id:history-scope');
    // a row opens its comment where it was said
    await app.press('id:history >> label:批注：标题出现太慢');
    await app.waitFor('id:note-focus', { timeout: 5000 });
    await app.screenshot(out(`feedback-history-open-${colorScheme}`));
  }, 90000);
