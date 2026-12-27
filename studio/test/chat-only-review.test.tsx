// Looking through a change on a phone, where History is a section of its own and draws its own frames: an element picked
// there plays its own stretch over and over (stopped with the play button), and a step of one element opens on that
// element. Needs a browser that draws the engine's frames, so it is run by hand.
// nsh test --target web test/chat-only-review.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// a step that changed the end logo alone
const ONE = '结尾 logo 放大到 260，看得清';

for (const colorScheme of THEMES)
  test(`a step of one element opens on it, looping its stretch (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 393,
      height: 852,
      colorScheme,
      storage: { 'moga.settings': ZH, 'moga.phone': 'on' },
    });
    await app.waitFor('id:phone', { timeout: 20000 });
    await app.waitFor('id:chat-pane', { timeout: 20000 });
    await app.press('id:phone-chat-close');
    await app.press('id:phone-tab-history');
    await app.waitFor(`id:history >> text:${ONE}`, { timeout: 20000 });
    await app.press(`id:history >> text:${ONE}`);
    await app.waitFor('id:compare-inline', { timeout: 10000 });
    // the one element is looked at at once, and its stretch loops
    await app.waitFor('id:compare-inline-span', { timeout: 10000 });
    await app.waitFor('id:compare-inline-loop', { timeout: 5000 });
    await app.waitUntil(() => app.shows('label:暂停'), { timeout: 5000 });
    await app.screenshot(out(`chat-only-loop-${colorScheme}`));
    // the play button stops it
    await app.press('id:compare-inline-play');
    await app.waitUntil(() => !app.shows('label:暂停'), { timeout: 3000 });
    expect(app.shows('id:compare-inline-span')).toBe(true);
  }, 90000);
