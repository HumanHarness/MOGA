// A reply's change before and after in the chat itself, with no preview on screen: its 对比 brings the turn's frames
// up under it. Expand the parts to jump to a change, or play the whole film.
// An orchestrator changes nothing itself: its reply carries the change its assignments made for the request.
// nsh test --target web test/turn-frames.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { open, THEMES, type Studio } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/turn-frames/${name}.png`;
const CHAT_ONLY = JSON.stringify({ layout: { t: 'stack', id: 'a', tabs: ['chat'] } });
const start = (colorScheme: 'light' | 'dark') =>
  open('./turn-frames-entry.tsx', {
    locale: 'zh-CN',
    width: 560,
    height: 1000,
    colorScheme,
    storage: { 'moga.settings': ZH, 'moga.layout.v2': CHAT_ONLY },
  });

const plays = (app: Studio) => app.accessibility('id:turn-frames-play')?.label === '暂停';

/** The reply's frames, scrolled to the top of the conversation. */
async function top(app: Studio, m: string) {
  await app.waitFor(`id:turn-frames-${m}`, { timeout: 15000 });
  await app.wait(800);
  const box = app.layout(`id:turn-frames-${m}`);
  const list = app.layout('id:messages');
  // where a short conversation leaves room to scroll
  if (box && list && box.y + box.height > list.y + list.height) await app.scroll('id:messages', box.y - list.y - 12);
  await app.wait(300);
}

for (const colorScheme of THEMES) {
  test(`a reply's before and after in the chat (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:compare-turn-mdemo02', { timeout: 60000 });
    await app.press('id:compare-turn-mdemo02');
    await top(app, 'mdemo02');
    expect(app.shows('id:panel-preview')).toBe(false);
    expect(app.count('id:compare-frame-input')).toBe(2);
    await app.screenshot(out(`turn-side-${colorScheme}`));
    // the whole film from its start
    await app.press('id:turn-frames-film');
    await app.waitUntil(() => plays(app), { timeout: 5000 });
    await app.press('id:turn-frames-play');
    await app.waitUntil(() => !plays(app), { timeout: 5000 });
  }, 150000);

  test(`an orchestrator's reply carries its assignments' change (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    await app.waitFor('id:compare-turn-mdemo02', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitUntil(() => app.texts().includes('两句都换好了。'), { timeout: 20000 });
    // its first reply handed the work on; the one after the report carries what the assignment changed
    await app.waitFor('id:turn-open-manswer04', { timeout: 20000 });
    expect(app.shows('id:turn-open-mhanded02')).toBe(false);
    await app.press('id:turn-open-manswer04');
    await top(app, 'manswer04');
    expect(app.count('id:compare-frame-input')).toBe(2);
    await app.screenshot(out(`turn-orchestrator-${colorScheme}`));
    // two stretches changed, folded into the frames until asked for; a press on one plays from there
    const parts = () => app.texts().filter((t) => /(first|last)$/.test(t));
    expect(parts()).toEqual([]);
    await app.press('id:turn-parts');
    await app.waitUntil(() => parts().length === 2, { timeout: 5000 });
    const at = () => Number(/^改动后 · 0:(\d+)/.exec(app.texts().find((t) => t.startsWith('改动后 · ')) ?? '')?.[1]);
    expect(at()).toBeLessThan(5);
    await app.press(`text:${parts()[1]!}`);
    await app.waitUntil(() => at() >= 9 && plays(app), { timeout: 5000 });
    await app.press('id:turn-frames-play');
    // ✕: the reply back to its one button
    await app.press('id:turn-frames-close');
    await app.waitFor('id:turn-open-manswer04', { timeout: 5000 });
    expect(app.shows('id:turn-frames-manswer04')).toBe(false);
  }, 90000);
}
