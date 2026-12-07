// A fix the agent says is done asks the person only 好了 or 还不行 (no line of text beside them, no 改回待处理 yet);
// 好了 settles the note, the two buttons go, and only then can it be opened again.
// nsh test --target web test/review-verdict.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { said } from './said';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the seeded note whose fix waits for the person's look
const TEXT = 'logo 再大一点，手机上看不清';

for (const colorScheme of ['dark', 'light'] as const)
  test(`a fix waiting for a look asks only 好了 or 还不行 (${colorScheme})`, async () => {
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
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    await app.waitFor('id:review-verdict', { timeout: 5000 });
    expect(app.shows('id:review-accept')).toBe(true);
    expect(app.shows('id:review-reject')).toBe(true);
    // still waiting for the verdict: nothing else to press, and no line asking what the buttons already ask
    expect(app.shows('id:reopen-note')).toBe(false);
    // 好了 is what settles it: no 标为已处理 beside it
    expect(app.shows('id:resolve-note')).toBe(false);
    expect(app.shows('text:Agent 说改好了，你看呢？')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`review-verdict-${colorScheme}`));
    if (colorScheme === 'dark') return; // dark runs first and leaves the note waiting; the light run settles it
    // 好了: the note is settled, the buttons go, and it can be opened again
    await app.press('id:review-accept');
    await app.waitUntil(() => !app.shows('id:review-verdict'), { timeout: 5000 });
    await app.waitFor('id:reopen-note', { timeout: 5000 });
    await app.waitFor('id:review-accepted', { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`review-verdict-accepted-${colorScheme}`));
  }, 90000);
