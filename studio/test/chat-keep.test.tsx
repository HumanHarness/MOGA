// A reply streaming in redraws only its own row, and only what changed in it: what the person opened or folded in the
// conversation stays as they left it while the steps keep coming (a tool call's input, the reply's work folded away).
// Against `moga serve` on its default port with the seeded project (node scripts/studio-seed.ts) and a model that takes
// its time, long enough for every check here (node scripts/slow-model.ts --steps 30; serve with
// MOGA_AGENT_URL=http://127.0.0.1:8797/v1 OPENCODE_GO_API_KEY=stub):
//   nsh test --target web test/chat-keep.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const said = (app: App, words: string) => app.texts().some((t) => t.includes(words));
/** The last step of the slow model's reply on screen. */
const step = (app: App) => Math.max(0, ...app.texts().map((t) => Number(/第 (\d+) 步/.exec(t)?.[1] ?? 0)));

for (const colorScheme of ['light', 'dark'] as const)
  test(`what the person opened stays while a reply streams in ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:new-chat', { timeout: 20000 });
    await app.press('id:new-chat');
    await app.waitFor('id:composer');
    await app.type('id:composer', '一步一步看一下这个工程。');
    await app.press('id:send');
    await app.waitUntil(() => app.count('id:message-user') >= 1, { timeout: 10000 });
    await app.waitUntil(() => said(app, '第 2 步'), { timeout: 20000 });

    // the reply's work, folded while it runs, stays folded as the next steps come in (a step every 0.7 s)
    await app.press('id:reply-work-toggle');
    await app.wait(100);
    expect(app.shows('id:reply-steps')).toBe(false);
    await app.wait(2100);
    expect(app.shows('id:reply-steps')).toBe(false);
    await app.screenshot(out(`chat-keep-folded-${colorScheme}`));

    // opened again: the first call's input, opened while the reply goes on, is still open two steps later
    await app.press('id:reply-work-toggle');
    await app.press('id:tool-call-press >> nth=0');
    await app.waitFor('id:tool-call-input', { timeout: 3000 });
    const now = step(app);
    await app.waitUntil(() => step(app) >= now + 2, { timeout: 20000 });
    await app.wait(300);
    expect(app.shows('id:tool-call-input')).toBe(true);
    // read back up to it
    await app.scroll('id:messages', -3000);
    await app.wait(300);
    await app.screenshot(out(`chat-keep-open-${colorScheme}`));
  }, 120000);
