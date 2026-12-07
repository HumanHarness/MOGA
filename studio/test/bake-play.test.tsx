// Bake, then play (studio/features/bake-play.tsx): the round button beside play bakes the seconds from the playhead to
// the end, its ring filling as they bake and nothing else on the page moving, then plays; the baked seconds show on the
// play bar's track ahead of the playhead, a tone lighter than the rest, as a video player shows what it has buffered.
// Pressed again while it bakes, it stops. Light and dark pictures of it waiting and of the bar once baked.
// nsh test --target web test/bake-play.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served by
// `moga serve` (where the preview bakes), with nothing baked yet (remove the project's out/baked first).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SIMPLE = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['preview'] },
    ],
  },
});
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`bake, then play bakes ahead, shows it on the bar and plays (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': SIMPLE },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await app.waitFor('id:bake-play', { timeout: 5000 });
    // beside play, as tall as it
    const play = app.layout('id:play')!;
    const bake = app.layout('id:bake-play')!;
    expect(bake.x).toBeGreaterThan(play.x + play.width);
    expect(Math.abs(bake.y + bake.height / 2 - (play.y + play.height / 2))).toBeLessThan(2);
    const frame = app.layout('id:stage-frame')!;
    const clock = app.layout('id:clock-chip')!;

    // pressed: it bakes first, with its ring, and the frame stays where it was (no note pushes it down)
    await app.press('id:bake-play');
    await app.waitFor('id:bake-play-ring', { timeout: 5000 });
    expect(app.accessibility('id:bake-play')?.label).toBe('停止烘焙');
    expect(app.layout('id:stage-frame')!.y).toBe(frame.y);
    // how many seconds are baked, in words, where the row had room: the clock and the rest stay where they were
    await app.waitFor('id:bake-count', { timeout: 5000 });
    expect(app.texts().some((t) => /^\d+ \/ \d+ 秒$/.test(t))).toBe(true);
    const now = app.layout('id:clock-chip')!;
    expect([now.x, now.y]).toEqual([clock.x, clock.y]);
    // what it has baked so far grows on the track in the accent colour, frame by frame
    await app.waitFor('id:playbar-making', { timeout: 60000 });
    const a = app.layout('id:playbar-making')!.width;
    await app.waitUntil(() => (app.layout('id:playbar-making')?.width ?? 0) > a, { timeout: 20000 });
    await app.wait(1000);
    await app.screenshot(out(`bake-play-waiting-${colorScheme}`));

    // pressed again it stops; pressed once more it goes on, and plays once every second is baked
    await app.press('id:bake-play');
    expect(app.shows('id:bake-play-ring')).toBe(false);
    expect(app.shows('id:bake-count')).toBe(false);
    await app.press('id:bake-play');
    await app.waitFor('label:暂停', { timeout: 240000 });
    expect(app.shows('id:bake-play-ring')).toBe(false);
    // playing, the accent goes back to the buffered tone
    expect(app.shows('id:playbar-making')).toBe(false);
    // paused just after it starts: the baked seconds, on the track ahead of the playhead
    await app.press('id:play');
    await app.waitFor('id:playbar-buffered', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`bake-play-baked-${colorScheme}`));
  }, 300000);
