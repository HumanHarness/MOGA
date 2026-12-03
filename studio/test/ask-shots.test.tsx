// A request of one sentence: the agent asks what changes the whole film before it starts, as options to tap (one, or
// several where it says so) with a field for the person's own words; agreeing by default does not answer them.
// Needs `moga serve` on its default port with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY).
// nsh test --target web test/ask-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the agent asks before it starts (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.review': JSON.stringify({ auto: true }) },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
    // press that lands only flashes it)
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.press('id:new-chat');
    await app.type('id:composer', '做一个咖啡店的宣传片');
    await app.press('id:send');
    await app.waitFor('id:ask-send', { timeout: 150000 });
    await app.wait(600);
    await app.screenshot(out(`ask-${colorScheme}`));
    // a pick on each question, and the person's own words on one: then it can be sent
    await app.press('id:option-0-0');
    await app.press('id:option-1-0');
    await app.type('id:own-0', '店里的屏幕也要放');
    await app.wait(300);
    await app.screenshot(out(`ask-picked-${colorScheme}`));
    if (colorScheme === 'dark') {
      await app.press('id:ask-skip');
      await app.waitFor('text:你让 Agent 自己决定', { timeout: 15000 });
    } else {
      // the rest picked too, as the agent asked them
      for (let n = 2; n < 4; n++) {
        await app.scroll('id:messages', 260);
        await app.press(`id:option-${n}-0`).catch(() => {});
      }
      await app.press('id:ask-send');
      await app.waitFor('text:你的回答', { timeout: 15000 });
    }
    expect(app.shows('id:ask-send')).toBe(false);
    await app.wait(600);
    await app.screenshot(out(`ask-answered-${colorScheme}`));
  }, 300000);
