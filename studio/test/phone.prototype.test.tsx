// PROTOTYPE (throwaway): the Studio at an iPhone's size (393×852 pt): the conversation with a reply's before/after
// in it, and the tab bar to the library and 历史.
// nsh test --target web test/phone.prototype.test.tsx, against a seeded demo (node scripts/studio-seed.ts, then
// node scripts/prototype-chat-compare-seed.ts <dir>) served on 8790.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/phone/${name}.png`;
const BIG = 'mdemo02';

/** Scroll the conversation so the viewer is in view. */
async function view(app: Awaited<ReturnType<typeof open>>, id: string) {
  await app.waitFor(`id:chat-compare-${id}`, { timeout: 15000 });
  await app.wait(800);
  const box = app.layout(`id:turn-preview-${id}`);
  const list = app.layout('id:messages');
  if (box && list) await app.scroll('id:messages', box.y - list.y - 12);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`phone (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 393,
      height: 852,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.prototype.phone': 'on',
        'moga.prototype.chat-compare': 'C',
      },
    });
    await app.waitFor('id:phone', { timeout: 20000 });
    await app.waitFor('id:sessions', { timeout: 20000 });
    await app.wait(1500);
    await app.screenshot(out(`0-start-${colorScheme}`));
    await app.press('id:sessions');
    await app.wait(800);
    await app.screenshot(out(`1-sessions-${colorScheme}`));
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor(`id:chat-compare-open-${BIG}`, { timeout: 20000 });
    // the big turn: the remake, 40+ elements
    await app.press(`id:chat-compare-open-${BIG}`);
    await view(app, BIG);
    await app.wait(3500);
    await app.press('id:chat-compare-play');
    await app.wait(300);
    await app.screenshot(out(`2-big-both-${colorScheme}`));
    await app.press('id:chat-compare-side-after');
    await app.wait(1500);
    await app.screenshot(out(`3-big-after-${colorScheme}`));
    // the other sections
    await app.press('id:phone-tab-library');
    await app.wait(2500);
    await app.screenshot(out(`5-library-${colorScheme}`));
    await app.press('id:phone-tab-history');
    await app.wait(2000);
    await app.screenshot(out(`6-history-${colorScheme}`));
  }, 180000);
