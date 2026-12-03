// With only the preview on screen, a piece of feedback still gets a stretch: the card under it has the film as a range
// slider, the picked part's time as a band, and two handles. Dragging a handle moves that end and the preview with it.
// nsh test --target web test/card-range.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const spanOf = (s: string) => s.match(/([\d.]+)(?: – ([\d.]+))? s$/);
for (const colorScheme of ['light', 'dark'] as const)
  test(`the card's range slider sets when (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.clear('id:clock');
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.keyboard.press('m');
    await app.waitFor('id:card-range', { timeout: 5000 });
    // the card's one-line chip: 画面 6.20 s, then 一段 6.20 – 6.53 s
    const span = () => app.texts().find((t) => /^(画面|一段) \d+\.\d\d( – \d+\.\d\d)? s$/.test(t)) ?? '';
    const before = spanOf(span());
    expect(before?.[2]).toBe(undefined);
    // from a moment, dragging right pulls the end out; the preview follows the handle
    await app.drag('id:card-range-to', { x: 40 });
    await app.waitUntil(() => !!spanOf(span())?.[2], { timeout: 3000 });
    const after = spanOf(span())!;
    expect(+after[1]!).toBe(+before![1]!);
    expect(+after[2]! > +after[1]!).toBe(true);
    // then the start, to the left
    await app.drag('id:card-range-from', { x: -30 });
    await app.waitUntil(() => +(spanOf(span())?.[1] ?? 99) < +after[1]!, { timeout: 3000 });
    // each end's time is over its handle, seconds and the frame, as it moves
    const fromTime = () => app.texts().find((t) => /^\d+\.\d\d s · f\d+$/.test(t)) ?? '';
    expect(fromTime()).toMatch(/ · f\d+$/);
    await app.wait(300);
    await app.screenshot(out(`card-range-${colorScheme}`));
  }, 60000);

test('the side panel holds what was said before about the picked element', async () => {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    network: 'live',
    locale: 'zh-CN',
    storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  // a pick no longer opens the 反馈与历史 panel: the card is in it
  if (!app.shows('id:history')) await app.press('id:rail-history');
  // a tap on the element's block on the timeline picks it
  await app.drag('id:part-action-cta', { x: 1 });
  await app.waitFor('id:feedback-compose', { timeout: 5000 });
  await app.waitFor('id:history', { timeout: 5000 });
  // the picture keeps its room: the feedback panel comes up right of the preview, not inside it
  const side = app.layout('id:feedback-compose')!,
    frame = app.layout('id:stage-frame')!;
  expect(frame.x + frame.width <= side.x).toBe(true);
  await app.wait(300);
  await app.screenshot(out('feedback-side-light'));
}, 60000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`dimensions and tags are there at once; the arrow beside 发表 picks what it does (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.drag('id:part-action-cta', { x: 1 });
    await app.waitFor('id:feedback-compose', { timeout: 5000 });
    // no 批注 press first: the rating dimensions and the box to write in are in sight
    await app.waitFor('id:feedback-draft', { timeout: 3000 });
    expect(app.shows('id:rate-可读性')).toBe(true);
    // 发表 shows once there is something to post
    await app.type('id:feedback-draft', '节奏');
    expect(app.texts()).toContain('记下');
    await app.press('id:feedback-after');
    await app.wait(300);
    await app.screenshot(out(`feedback-after-${colorScheme}`));
    await app.press('label:发到当前对话（没有就新开）');
    await app.waitUntil(() => app.texts().includes('发到对话'), { timeout: 3000 });
    // back to the default for the next run
    await app.press('id:feedback-after');
    await app.press('label:只记下，在对话框里引用');
  }, 60000);
