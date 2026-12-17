// A track composition in TSX on the web target (docs/decisions/timeline.md #1864): its tracks are the timeline's rows; a
// click in the gap between two clips of the main track picks the gap, and Delete closes it (close_gaps), one undo; the
// header's magnetic main track switch turns on, and then a clip deleted from track 1 pulls the next one back.
// Pictures land in out/studio-nsh/timeline-gaps-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/tracks.tsx as compositions/tracks.tsx>`
// on its default port: nsh test --target web test/timeline-gaps.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a gap on the main track is picked and closed; the magnetic main track ripples a delete (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'tracks');
    await app.waitFor('id:palette-row-composition:tracks', { timeout: 5000 });
    await app.press('id:palette-row-composition:tracks');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-main/shot-b', { timeout: 10000 });
    // the web target's preview cannot start its engine worker: its notice would cover the lowest rows
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    const x = (id: string) => app.layout(`id:timeline-clip-${id}`)!.x;
    const a = app.layout('id:timeline-clip-main/shot-a')!;
    const b0 = x('main/shot-b');
    const title0 = x('titles/title');
    expect(b0).toBeGreaterThan(a.x + a.width + 10);

    // a click between the two shots (the middle of the track: the fixture's gap holds it) picks the gap
    await app.drag('id:timeline-row-main', { x: 0, y: 0 });
    await app.waitFor('id:timeline-gap-main', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-gaps-picked-${colorScheme}`));

    // Delete closes it: shot-b comes back against shot-a; the title, on a track that does not sync, stays
    await app.keyboard.press('backspace');
    await app.waitUntil(() => Math.abs(x('main/shot-b') - (a.x + a.width)) < 3, { timeout: 5000 });
    expect(app.shows('id:timeline-gap-main')).toBe(false);
    expect(Math.abs(x('titles/title') - title0)).toBeLessThan(2);
    await app.wait(400);
    await app.screenshot(out(`timeline-gaps-closed-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => Math.abs(x('main/shot-b') - b0) < 3, { timeout: 5000 });

    // the magnetic main track: off, then on; shot-a deleted pulls shot-b back by its length
    expect(app.accessibility('id:timeline-magnetic')?.selected ?? false).toBe(false);
    await app.press('id:timeline-magnetic');
    await app.waitUntil(() => app.accessibility('id:timeline-magnetic')?.selected === true, { timeout: 3000 });
    await app.drag('id:timeline-clip-main/shot-a', { x: 0, y: 0 });
    await app.keyboard.press('backspace');
    await app.waitUntil(() => !app.shows('id:timeline-clip-main/shot-a'), { timeout: 5000 });
    await app.waitUntil(() => Math.abs(x('main/shot-b') - (b0 - a.width)) < 3, { timeout: 5000 });
    expect(Math.abs(x('titles/title') - title0)).toBeLessThan(2);
    await app.wait(400);
    await app.screenshot(out(`timeline-gaps-magnetic-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-main/shot-a', { timeout: 5000 });
    await app.press('id:timeline-magnetic');
  }, 120000);
