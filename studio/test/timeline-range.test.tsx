// The work area on the timeline panel (docs/decisions/timeline.md §7.1, §7.5): a drag on the range bar under the time
// ruler picks a stretch of time alone, drawn on the bar, the ruler and behind the lanes; the pick toolbar then offers
// loop, and 批注's start and end are that stretch. A drag of its end moves the end; a press that does not move lets it
// go. A box drawn from a lane's empty space picks the elements it touches with its edges as their stretch; with Alt,
// only the stretch. Pictures land in out/studio-nsh/timeline-range-*.png.
// Against a running `moga serve` on its default port with the seeded demo (node scripts/studio-seed.ts):
//   nsh test --target web test/timeline-range.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** A drag on `target` from `from` (points in it) by `dx`, `dy`, in steps as a hand moves. */
let finger = 0;
type App = Awaited<ReturnType<typeof open>>;
const dragAt = (app: App, target: string, from: { x: number; y: number }, dx: number, dy = 0) =>
  app.touch([
    {
      id: ++finger,
      actions: [
        { type: 'down', target, position: from },
        { type: 'move', position: { x: from.x + Math.sign(dx) * 6, y: from.y } },
        { type: 'move', position: { x: from.x + dx / 2, y: from.y + dy / 2 } },
        { type: 'move', position: { x: from.x + dx, y: from.y + dy } },
        { type: 'up' },
      ],
    },
  ]);

const start = async (colorScheme: 'light' | 'dark') => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
  await app.wait(600);
  return app;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`the range bar picks a stretch, drawn on the ruler and the lanes, the words' start and end (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    expect(app.layout('id:timeline-work-area')).toBeNull();
    // from a quarter of the way along to the middle
    const bar = app.layout('id:timeline-range-bar')!;
    const head = app.layout('id:timeline-playhead')!;
    await dragAt(app, 'id:timeline-range-bar', { x: bar.width / 4, y: bar.height / 2 }, bar.width / 4);
    await app.waitFor('id:timeline-work-area', { timeout: 3000 });
    const band = app.layout('id:timeline-work-area')!;
    expect(Math.abs(band.x - (bar.x + bar.width / 4))).toBeLessThan(12);
    expect(Math.abs(band.width - bar.width / 4)).toBeLessThan(12);
    // the same band on the ruler and behind the lanes; the playhead stays where it was
    expect(Math.abs(app.layout('id:timeline-ruler-work-area')!.x - band.x)).toBeLessThan(2);
    expect(Math.abs(app.layout('id:timeline-lanes-work-area')!.x - band.x)).toBeLessThan(2);
    expect(Math.abs(app.layout('id:timeline-playhead')!.x - head.x)).toBeLessThan(2);
    // a stretch alone: its toolbar offers loop before 批注
    await app.waitFor('id:pick-toolbar', { timeout: 3000 });
    expect(app.shows('id:pick-loop')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`timeline-range-picked-${colorScheme}`));
    // 批注's start and end are the stretch
    await app.keyboard.press('c');
    await app.waitFor('id:toolbar-range-to', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.waitFor('id:pick-toolbar', { timeout: 3000 });
    // its end dragged further moves the end
    await dragAt(app, 'id:timeline-range-bar', { x: bar.width / 2, y: bar.height / 2 }, bar.width / 8);
    await app.wait(300);
    expect(Math.abs(app.layout('id:timeline-work-area')!.width - (bar.width * 3) / 8)).toBeLessThan(12);
    // a press off it that does not move lets it go
    await app.press('id:timeline-range-bar', { position: { x: bar.width - 8, y: bar.height / 2 } });
    await app.waitUntil(() => !app.layout('id:timeline-work-area'), { timeout: 3000 });
    expect(app.layout('id:timeline-lanes-work-area')).toBeNull();
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`a box from a lane's empty space picks the elements it touches with its stretch; Alt only the stretch (${colorScheme})`, async () => {
    const app = await start(colorScheme);
    const row = app.layout('id:timeline-row-intro')!;
    const clip = app.layout('id:timeline-clip-intro')!;
    // from the empty space after the clip back across its end, down past the row
    const after = clip.x + clip.width + 24;
    expect(after).toBeLessThan(row.x + row.width - 8);
    await dragAt(app, 'id:timeline-row-intro', { x: after - row.x, y: row.height / 2 }, -48, row.height);
    await app.waitFor('id:pick-toolbar', { timeout: 3000 });
    await app.waitFor('id:timeline-work-area', { timeout: 3000 });
    // an element picked: no loop, 批注 carries the box's stretch
    expect(app.shows('id:pick-loop')).toBe(false);
    const band = app.layout('id:timeline-lanes-work-area')!;
    expect(Math.abs(band.x + band.width - after)).toBeLessThan(12);
    await app.wait(300);
    await app.screenshot(out(`timeline-range-box-${colorScheme}`));
    // with Alt, the same box picks only the stretch: loop shows
    await app.keyboard.down('Alt');
    await dragAt(app, 'id:timeline-row-intro', { x: after - row.x, y: row.height / 2 }, -48, row.height);
    await app.keyboard.up('Alt');
    await app.waitFor('id:pick-loop', { timeout: 3000 });
    // a press on the lane's empty space lets the pick go
    await app.press('id:timeline-row-intro', { position: { x: after - row.x, y: row.height / 2 } });
    await app.waitUntil(() => !app.shows('id:pick-toolbar'), { timeout: 3000 });
  });
