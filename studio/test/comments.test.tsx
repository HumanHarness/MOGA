// 反馈与历史: every comment, finding and good / bad mark, each heading the changes made for it, and the changes made for
// no feedback, in one list; chips narrow it to feedback, changes, or what waits for a look. A row opens its comment on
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
    await app.waitFor('id:history >> label:AI 评审：结尾 logo 太小，看不清');
    await app.screenshot(out(`feedback-history-${colorScheme}`));
    // only feedback: the threads, each with the changes made for it
    await app.press('id:history-filter-feedback');
    await app.wait(300);
    expect(app.shows('id:history >> label:批注：标题出现太慢')).toBe(true);
    await app.screenshot(out(`feedback-history-threads-${colorScheme}`));
    // only changes: the history as it was, no feedback rows
    await app.press('id:history-filter-changes');
    await app.wait(300);
    expect(app.shows('id:history >> label:批注：标题出现太慢')).toBe(false);
    await app.press('id:history-filter-all');
    // a row opens its comment where it was said
    await app.press('id:history >> label:批注：标题出现太慢');
    await app.waitFor('id:note-focus', { timeout: 5000 });
    await app.screenshot(out(`feedback-history-open-${colorScheme}`));
  }, 90000);
