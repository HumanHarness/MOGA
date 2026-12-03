// Ways to begin on an empty conversation: cards that hand the composer the start of a message (and open its @ list),
// open the sample project, or start the tour.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`starter cards (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.onboarded': '1' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    if (!app.shows('id:new-chat')) await app.press('id:rail-chat');
    await app.press('id:new-chat');
    await app.waitFor('id:starters', { timeout: 5000 });
    for (const id of ['site', 'document', 'script', 'assets', 'reference', 'sample', 'tour']) expect(app.shows(`id:starter-${id}`)).toBe(true);
    await app.screenshot(out(`starters-${colorScheme}`));
    // a card that needs the person's own files: the start of a message, and a place to drop or pick them
    await app.press('id:starter-assets');
    await app.waitFor('id:composer-drop-zone', { timeout: 5000 });
    expect(app.texts().some((t) => t.includes('用这些素材做一支 15 秒的短片'))).toBe(true);
    await app.screenshot(out(`starters-assets-${colorScheme}`));
    // a document to make a film from: PDF, Word or Markdown, read page by page and cited
    await app.press('id:drop-zone-close');
    await app.press('id:new-chat');
    await app.press('id:starter-document');
    await app.waitFor('id:composer-drop-zone', { timeout: 5000 });
    expect(app.texts().some((t) => t.includes('根据这份文档做一支讲解视频'))).toBe(true);
    await app.screenshot(out(`starters-document-${colorScheme}`));
    // the sample opens in this window; inside it, its own card goes away
    await app.press('id:new-chat');
    await app.press('id:starter-sample');
    await app.waitFor('id:tab-composition-promo', { timeout: 20000 });
    await app.waitUntil(() => !app.shows('id:starter-sample'), { timeout: 5000 });
    await app.screenshot(out(`starters-sample-${colorScheme}`));
  }, 120000);

// in a short window the cards scroll, down to the last one
test('starter cards scroll in a short window', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1280,
    height: 560,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.onboarded': '1' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  if (!app.shows('id:new-chat')) await app.press('id:rail-chat');
  await app.press('id:new-chat');
  await app.waitFor('id:starters', { timeout: 5000 });
  await app.screenshot(out('starters-short-top'));
  await app.scroll('id:chat-empty', 800);
  await app.wait(300);
  await app.screenshot(out('starters-short-scrolled'));
  await app.press('id:starter-tour');
  await app.waitFor('id:guide-intro', { timeout: 5000 });
}, 60000);
