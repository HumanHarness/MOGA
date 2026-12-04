// PROTOTYPE (throwaway): pictures of the three ways to show a reply's before/after in the chat panel alone.
// nsh test --target web test/chat-compare.prototype.test.tsx, against a seeded demo (node scripts/studio-seed.ts, then
// node scripts/prototype-chat-compare-seed.ts <dir>) served on 8790.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/chat-compare/${name}.png`;
const CHAT_ONLY = JSON.stringify({ layout: { t: 'stack', id: 'a', tabs: ['chat'] } });
const BIG = 'mdemo02';
const SMALL = 'mdemo04';

const start = (colorScheme: 'light' | 'dark', variant: string) =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 560,
    height: 1000,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.layout.v2': CHAT_ONLY,
      'moga.prototype.chat-compare': variant,
    },
  });

async function openChat(app: Awaited<ReturnType<typeof start>>) {
  await app.waitFor('id:sessions', { timeout: 20000 });
  await app.press('id:sessions');
  await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
  await app.waitFor(`id:chat-compare-open-${SMALL}`, { timeout: 20000 });
}
/** Scroll the conversation so the viewer is in view. */
async function view(app: Awaited<ReturnType<typeof start>>, id: string) {
  await app.waitFor(`id:chat-compare-${id}`, { timeout: 15000 });
  await app.wait(800);
  const box = app.layout(`id:turn-preview-${id}`);
  const list = app.layout('id:messages');
  if (box && list) await app.scroll('id:messages', box.y - list.y - 12);
}

for (const colorScheme of ['light', 'dark'] as const)
  for (const v of ['A', 'B', 'C'] as const)
    test(`variant ${v} (${colorScheme})`, async () => {
      const app = await start(colorScheme, v);
      await openChat(app);
      // the big turn: the remake, 40+ elements
      await app.press(`id:chat-compare-open-${BIG}`);
      await view(app, BIG);
      await app.wait(3500);
      await app.press('id:chat-compare-play');
      await app.wait(300);
      await app.screenshot(out(`${v}-big-both-${colorScheme}`));
      if (v === 'A') {
        await app.press('id:chat-compare-group-team');
        await app.wait(2500);
        await app.press('id:chat-compare-play');
        await app.screenshot(out(`${v}-big-group-${colorScheme}`));
      }
      if (v === 'B') {
        for (let k = 0; k < 4; k++) await app.press('id:chat-compare-next');
        await app.wait(2500);
        await app.press('id:chat-compare-play');
        await app.screenshot(out(`${v}-big-next-${colorScheme}`));
      }
      // one side alone
      await app.press('id:chat-compare-side-after');
      await app.wait(1500);
      await app.screenshot(out(`${v}-big-after-${colorScheme}`));
      await app.press('id:chat-compare-side-before');
      await app.wait(1500);
      await app.screenshot(out(`${v}-big-before-${colorScheme}`));
      // the whole film
      await app.press('id:chat-compare-side-after');
      await app.press('id:chat-compare-film');
      await app.wait(2500);
      await app.press('id:chat-compare-play');
      await app.screenshot(out(`${v}-film-${colorScheme}`));
      // the small turn: two elements
      await app.scroll('id:messages', 20000);
      await app.wait(800);
      await app.press(`id:chat-compare-open-${SMALL}`);
      await view(app, SMALL);
      await app.wait(3500);
      await app.press('id:chat-compare-play');
      await app.wait(300);
      await app.screenshot(out(`${v}-small-${colorScheme}`));
    }, 150000);
