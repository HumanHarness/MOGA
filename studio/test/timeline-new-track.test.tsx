// A clip dragged to the seam between two tracks of a track composition in TSX goes onto a new track made there, on the
// web target (docs/decisions/timeline.md §7.3, #1864): a line shows the seam while held; letting go is one change, and
// one undo takes the track away again. Pictures land in out/studio-nsh/timeline-new-track-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/tracks.tsx as compositions/tracks.tsx>`
// on its default port: nsh test --target web test/timeline-new-track.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip dropped between two tracks goes onto a new track there (${colorScheme})`, async () => {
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
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    const y = (id: string) => app.layout(`id:${id}`)!.y;
    const main = app.layout('id:timeline-row-main')!;
    expect(app.shows('id:timeline-row-v3')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`timeline-new-track-before-${colorScheme}`));

    // shot-b dragged up half a lane: onto the seam between track 1 (main) and track 2 (titles)
    await app.drag('id:timeline-clip-main/shot-b', { x: 0, y: -main.height / 2 });
    await app.waitFor('id:timeline-row-v3', { timeout: 5000 });
    await app.waitFor('id:timeline-clip-v3/shot-b', { timeout: 5000 });
    expect(y('timeline-row-v3')).toBeGreaterThan(y('timeline-row-titles'));
    expect(y('timeline-row-v3')).toBeLessThan(y('timeline-row-main'));
    expect(app.shows('id:timeline-new-track-line')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`timeline-new-track-${colorScheme}`));

    // one undo: the track goes, shot-b is back on main
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-main/shot-b', { timeout: 5000 });
    expect(app.shows('id:timeline-row-v3')).toBe(false);
  }, 120000);
