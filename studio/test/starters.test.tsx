// The empty conversation: with no model service set up it shows its title and nothing else (the composer asks for
// one); with one, 试试案例 opens two starters (the Marketplace's hot packages as its own cards, and making a film from
// one's own files)
// 了解 MOGA 能做什么 puts a message in the composer asking the agent to say what MOGA does and show it with a tour, and
// 查看演示教程 starts the tour. The rail's Marketplace switch opens the Hub's packages, hottest first.
// Against `pnpm serve` (a model ready) on 8790; the no-model case wants a second `moga serve` with no model service,
// on 8792 (`moga serve --port 8792` with no model service: no keys, no Claude Code or Codex on its PATH).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const NO_MODEL = 'http://127.0.0.1:8792';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const storage = (extra: Record<string, string> = {}) => ({
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.launcher': 'off',
  'moga.onboarded': '1',
  'moga.seen-version': '99.0.0',
  ...extra,
});

async function emptyChat(colorScheme: 'light' | 'dark', extra: Record<string, string> = {}) {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1280, height: 800, colorScheme, network: 'live', storage: storage(extra) });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  if (!app.shows('id:new-chat')) await app.press('id:rail-chat');
  await app.press('id:new-chat');
  await app.waitFor('id:chat-empty', { timeout: 5000 });
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/list_engines')));
  await app.wait(500);
  return app;
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no model: only the title (${colorScheme})`, async () => {
    const app = await emptyChat(colorScheme, { 'moga.server': NO_MODEL });
    await app.waitFor('id:chat-setup', { timeout: 10000 });
    expect(app.shows('id:starters-try')).toBe(false);
    expect(app.shows('id:starters')).toBe(false);
    await app.screenshot(out(`starters-no-model-${colorScheme}`));
  }, 60000);

  test(`model ready: 试试案例 opens two starters (${colorScheme})`, async () => {
    const app = await emptyChat(colorScheme);
    await app.waitFor('id:starters-try', { timeout: 10000 });
    expect(app.shows('id:starters-tutorial')).toBe(true);
    expect(app.shows('id:starters')).toBe(false);
    await app.screenshot(out(`starters-ready-${colorScheme}`));
    await app.press('id:starters-try');
    await app.waitFor('id:starters', { timeout: 5000 });
    for (const id of ['market', 'assets']) expect(app.shows(`id:starter-${id}`)).toBe(true);
    for (const id of ['site', 'document', 'script', 'reference', 'sample', 'tour']) expect(app.shows(`id:starter-${id}`)).toBe(false);
    // the Marketplace's own cards, in a row: 导入 brings one in as the panel does, then offers to use it
    await app.waitFor('id:starter-market-list', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`starters-open-${colorScheme}`));
    const card = app.texts().includes('Stat tile') ? '@moga/stat-tile' : '';
    if (card && app.shows(`id:online-import-${card}`)) {
      await app.press(`id:online-import-${card}`);
      await app.waitFor(`id:online-imported-${card}`, { timeout: 15000 });
      expect(app.texts().some((t) => t.includes('「Stat tile」'))).toBe(true);
      await app.wait(600);
      await app.screenshot(out(`starters-imported-${colorScheme}`));
    }
    // 更多: the Marketplace panel, every package
    await app.press('id:starter-market-more');
    await app.waitFor('id:market-search', { timeout: 5000 });
    await app.waitFor('id:online', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`starters-more-${colorScheme}`));
    await app.press('id:rail-chat');
    await app.waitFor('id:starter-assets', { timeout: 5000 });
    // files of any kind: the start of a message, and a place to drop or pick them
    await app.press('id:starter-assets');
    await app.waitFor('id:composer-drop-zone', { timeout: 5000 });
    expect(app.texts().some((t) => t.includes('用这些素材做一支短片'))).toBe(true);
  }, 60000);

  test(`model ready: 了解 MOGA 能做什么 asks the agent for a tour (${colorScheme})`, async () => {
    const app = await emptyChat(colorScheme);
    await app.waitFor('id:starters-learn', { timeout: 10000 });
    await app.wait(300);
    await app.screenshot(out(`starters-learn-${colorScheme}`));
    // the message is the person's to send: it waits in the composer, with the caret there
    await app.press('id:starters-learn');
    await app.waitUntil(() => (app.value('id:composer') ?? '').includes('画面引导'), { timeout: 5000 });
    await app.wait(300);
    await app.screenshot(out(`starters-learn-filled-${colorScheme}`));
  }, 60000);

  test(`the rail's Marketplace switch (${colorScheme})`, async () => {
    const app = await emptyChat(colorScheme);
    await app.press('id:rail-market');
    await app.waitFor('id:market-search', { timeout: 5000 });
    await app.waitFor('id:online', { timeout: 5000 });
    await app.wait(1500);
    await app.screenshot(out(`starters-market-${colorScheme}`));
  }, 60000);
}

// in a short window the opened starters scroll, down to the last one
test('starters scroll in a short window', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1280, height: 560, colorScheme: 'light', network: 'live', storage: storage() });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  if (!app.shows('id:new-chat')) await app.press('id:rail-chat');
  await app.press('id:new-chat');
  await app.waitFor('id:starters-try', { timeout: 10000 });
  await app.press('id:starters-try');
  await app.waitFor('id:starters', { timeout: 5000 });
  await app.scroll('id:chat-empty', 800);
  await app.wait(300);
  await app.screenshot(out('starters-short-scrolled'));
  await app.press('id:starters-tutorial');
  await app.waitFor('id:guide-intro', { timeout: 5000 });
}, 60000);
