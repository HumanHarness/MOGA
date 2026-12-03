// Looking through a change in the chat-only layout (仅对话): an element picked plays its own stretch over and over
// (stopped with the play button, a drag on the bar or a wheel over the frames); a step of one element opens on that
// element; ↑ ↓ and the arrows by the title go through a step's elements; a verdict stays on the element it was given
// to. The composer has a + for files, and says so while the conversation is empty.
// nsh test --target web test/chat-only-review.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790)
// with the steps chat-only-tune.test.tsx adds.
import { open, test } from 'nsh/test';
import { compareSetting } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CHAT_ONLY = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat', 'library'] },
      { t: 'stack', id: 'b', tabs: ['history'] },
    ],
  },
});
// the agent's remake of the teaser (many elements), and a step that changed the end logo's entrance alone
const MANY = '换成实拍素材、纹理和光效，镜头慢推';
const ONE = '结尾 logo 缓出放大进场';

const start = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': CHAT_ONLY },
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a step of one element opens on it, looping its stretch (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:history', { timeout: 20000 });
    await app.press(`text:${ONE}`);
    await app.waitFor('id:compare-inline', { timeout: 10000 });
    // the one element is looked at at once, its knobs open, and its stretch loops
    await app.waitFor('id:compare-inline-span', { timeout: 10000 });
    await app.waitFor('id:compare-inline-loop', { timeout: 5000 });
    await app.wait(2500);
    await app.screenshot(out(`chat-only-loop-${colorScheme}`));
    // the play button stops it
    await app.press('id:compare-inline-play');
  }, 90000);

  test(`↑ ↓ go through a step's elements, the look picked stays (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:history', { timeout: 20000 });
    await app.press(`text:${MANY}`);
    await app.waitFor('id:compare-place', { timeout: 10000 });
    await compareSetting(app, 'look-wipe');
    const place = () => app.accessibility('id:compare-place')?.name ?? '';
    const at = (k: number) => app.waitUntil(() => place().startsWith(`${k}/`), { timeout: 10000 });
    await app.press('id:compare-next-change');
    await at(1);
    if (!app.shows('id:compare-wipe')) throw new Error('the wipe picked went back to side by side');
    await app.keyboard.press('down');
    await at(2);
    await app.keyboard.press('down');
    await at(3);
    await app.wait(2000);
    await app.screenshot(out(`chat-only-next-${colorScheme}`));
    await app.keyboard.press('up');
    await at(2);
    if (!app.shows('id:compare-wipe')) throw new Error(`the wipe picked went back to side by side (${place()})`);
  }, 90000);

  test(`the composer offers + for files (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:composer-add', { timeout: 20000 });
    await app.press('id:new-chat');
    await app.wait(800);
    await app.screenshot(out(`chat-only-composer-add-${colorScheme}`));
  }, 60000);
}
