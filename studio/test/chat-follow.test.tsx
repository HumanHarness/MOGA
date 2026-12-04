// The conversation follows a reply only while the person is at its end: scrolled up to read back, a reply streaming in
// leaves what they read where it is, 回到底部 takes them down and follows again, and sending always goes to the end.
// Against `moga serve` on its default port with the seeded project (node scripts/studio-seed.ts) and a model that takes
// its time (node scripts/slow-model.ts; serve with MOGA_AGENT_URL=http://127.0.0.1:8797/v1 OPENCODE_GO_API_KEY=stub):
//   nsh test --target web test/chat-follow.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const opened = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    // short enough that a few steps of the reply fill the conversation
    height: 640,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });

/** Where the conversation's first message is drawn: it moves on screen only when the list scrolls. */
const top = (app: App) => app.layout('id:message-user >> nth=0')!.y;
/** How far the end of the last reply is below the list's bottom edge (0 or less: it is in sight). */
const below = (app: App) => {
  const list = app.layout('id:messages')!;
  const last = app.layout(`id:message-agent >> nth=${app.count('id:message-agent') - 1}`)!;
  return last.y + last.height - (list.y + list.height);
};

const send = async (app: App, text: string, n = 1) => {
  await app.type('id:composer', text);
  await app.press('id:send');
  // the n-th message of the person's stands in the conversation
  await app.waitUntil(() => app.count('id:message-user') >= n, { timeout: 10000 });
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`a streaming reply leaves the person where they scrolled ${colorScheme}`, async () => {
    const app = await opened(colorScheme);
    await app.waitFor('id:new-chat', { timeout: 20000 });
    await app.press('id:new-chat');
    await app.waitFor('id:composer');
    await send(app, '一步一步看一下这个工程。');
    await app.waitFor('id:message-agent', { timeout: 10000 });
    // a few steps in, the reply runs past the list's bottom and the list follows it
    await app.waitUntil(() => app.texts().some((t) => t.includes('第 4 步')), { timeout: 20000 });
    await app.wait(300);
    expect(app.shows('id:to-end')).toBe(false);

    // read back: scrolled up, the steps that come in after leave the first message where it is
    await app.scroll('id:messages', -400);
    await app.waitFor('id:to-end', { timeout: 3000 });
    const at = top(app);
    await app.waitUntil(() => app.texts().some((t) => t.includes('第 7 步')), { timeout: 20000 });
    await app.wait(300);
    expect(Math.abs(top(app) - at)).toBeLessThan(2);
    expect(app.shows('id:to-end')).toBe(true);
    await app.screenshot(out(`chat-follow-away-${colorScheme}`));

    // 回到底部 goes to the end and follows the reply again
    await app.press('id:to-end');
    await app.waitUntil(() => app.texts().some((t) => t.includes('第 9 步')), { timeout: 20000 });
    await app.wait(300);
    expect(below(app)).toBeLessThan(2);
    expect(app.shows('id:to-end')).toBe(false);
    await app.screenshot(out(`chat-follow-end-${colorScheme}`));

    // scrolled up by hand again, then back down by hand: following resumes
    await app.scroll('id:messages', -400);
    await app.waitFor('id:to-end', { timeout: 3000 });
    await app.scroll('id:messages', 3000);
    await app.waitUntil(() => app.texts().some((t) => t.includes('第 11 步')), { timeout: 20000 });
    await app.wait(300);
    expect(below(app)).toBeLessThan(2);
    expect(app.shows('id:to-end')).toBe(false);
  }, 120000);

test('sending goes to the end even when scrolled up', async () => {
  const app = await opened('light');
  await app.waitFor('id:new-chat', { timeout: 20000 });
  await app.press('id:new-chat');
  await app.waitFor('id:composer');
  await send(app, '一步一步看一下这个工程。');
  // the whole turn, so the next message is a new turn
  await app.waitUntil(() => app.texts().some((t) => t.includes('看完了。')), { timeout: 60000 });
  await app.waitFor('id:send', { timeout: 10000 });
  await app.scroll('id:messages', -2000);
  await app.waitFor('id:to-end', { timeout: 3000 });
  await send(app, '再看一遍。', 2);
  await app.waitFor('id:message-agent >> nth=1', { timeout: 10000 });
  await app.wait(300);
  expect(below(app)).toBeLessThan(2);
  expect(app.shows('id:to-end')).toBe(false);
}, 120000);
