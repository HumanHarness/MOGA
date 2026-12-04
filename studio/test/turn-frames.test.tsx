// A reply's change before and after in the chat itself, with no preview on screen: its 对比 brings the turn's frames
// up under it; they play only the stretches the turn changed, a part of the film is a chip that jumps there, the look
// is picked under them (before alone, wipe, onion skin, side by side, after alone), and 全片 plays the whole film. (A
// sideways swipe over the frames scrubs through the frames' own wheel layer, as on the preview: wheel-scrub.test.ts.)
// An orchestrator changes nothing itself: its reply carries the change its assignments made for the request.
// nsh test --target web test/turn-frames.test.tsx, against a freshly seeded demo with its extra turns
// (node scripts/studio-seed.ts, then node scripts/studio-seed-turns.ts <dir>, served on 8790).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/turn-frames/${name}.png`;
const CHAT_ONLY = JSON.stringify({ layout: { t: 'stack', id: 'a', tabs: ['chat'] } });
const LOOKS = ['before', 'onion', 'side', 'after', 'wipe'] as const;

const start = (colorScheme: 'light' | 'dark') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 560,
    height: 1000,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': CHAT_ONLY, 'moga.compare-look': 'wipe' },
  });
type App = Awaited<ReturnType<typeof start>>;

/** The reply's frames, scrolled to the top of the conversation. */
async function frames(app: App, m: string) {
  await app.waitFor(`id:compare-turn-${m}`, { timeout: 20000 });
  await app.press(`id:compare-turn-${m}`);
  await app.waitFor(`id:turn-frames-${m}`, { timeout: 15000 });
  await app.wait(800);
  await top(app, m);
  await app.wait(3000);
}
async function top(app: App, m: string) {
  const box = app.layout(`id:turn-frames-${m}`);
  const list = app.layout('id:messages');
  if (box && list) await app.scroll('id:messages', box.y - list.y - 12);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a reply's before and after in the chat (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:sessions', { timeout: 20000 });
    await app.press('id:sessions');
    await app.waitFor('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃', { timeout: 15000 });
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    // the remake: forty-odd elements in one pair of frames, its parts as chips
    await frames(app, 'mdemo02');
    expect(app.shows('id:turn-part-intro')).toBe(true);
    expect(app.shows('id:history')).toBe(false);
    await app.press('id:turn-frames-play');
    await app.screenshot(out(`turn-wipe-${colorScheme}`));
    // a part of the film: the frames go there
    await app.press('id:turn-part-endcard');
    await app.wait(1500);
    await app.press('id:turn-frames-play');
    await app.screenshot(out(`turn-part-${colorScheme}`));
    // every look, picked under the frames
    for (const l of LOOKS) {
      await app.press(`id:turn-look-${l}`);
      await app.waitFor(`id:compare-${l}`, { timeout: 5000 });
      await app.wait(1500);
      await top(app, 'mdemo02');
      await app.screenshot(out(`turn-look-${l}-${colorScheme}`));
    }
    // the whole film from its start
    await app.press('id:turn-frames-film');
    await app.wait(2500);
    await app.press('id:turn-frames-play');
    await app.screenshot(out(`turn-film-${colorScheme}`));
    // a reply that changed two elements: each is a part of its own
    await app.scroll('id:messages', 20000);
    await frames(app, 'mdemo04');
    expect(app.shows('id:turn-part-c:teaser/intro/kicker')).toBe(true);
    expect(app.shows('id:turn-frames-mdemo02')).toBe(false);
    await app.press('id:turn-frames-play');
    await app.screenshot(out(`turn-small-${colorScheme}`));
  }, 150000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`an orchestrator's reply carries its assignments' change (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    // the newest conversation is the one open
    // its first reply handed the work on; the one after the report carries what the assignment changed
    await app.waitFor('id:turn-open-mdemo14', { timeout: 20000 });
    expect(app.shows('id:turn-open-mdemo12')).toBe(false);
    await app.press('id:turn-open-mdemo14');
    await app.waitFor('id:turn-frames-mdemo14', { timeout: 15000 });
    await top(app, 'mdemo14');
    await app.wait(3000);
    await app.press('id:turn-frames-play');
    await app.screenshot(out(`turn-orchestrator-${colorScheme}`));
  }, 90000);
