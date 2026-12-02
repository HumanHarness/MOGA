// The feedback panel: every comment, finding and good / bad mark in one list, narrowed by a search and chips; a row
// opens its comment on the timeline, and a person's open comment can be settled from its row.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`feedback panel ${colorScheme}`, async () => {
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
    await app.waitFor('id:comments');
    await app.waitFor('id:comments >> label:AI 评审：结尾 logo 太小，看不清');
    await app.screenshot(out(`comments-${colorScheme}`));
    // a search narrows it
    await app.type('id:comments-search', 'logo');
    await app.wait(200);
    expect(app.shows('id:comments >> label:批注：标题出现太慢')).toBe(false);
    await app.clear('id:comments-search');
    // only the model's findings
    await app.press('id:comments-kind-judge');
    expect(app.shows('id:comments >> label:批注：标题出现太慢')).toBe(false);
    expect(app.shows('id:comments >> label:AI 评审：结尾 logo 太小，看不清')).toBe(true);
    await app.press('id:comments-kind-judge');
    // a row opens its comment where it was said
    await app.press('id:comments >> label:批注：标题出现太慢');
    await app.waitFor('id:note-focus', { timeout: 5000 });
    await app.screenshot(out(`comments-open-${colorScheme}`));
  }, 90000);
