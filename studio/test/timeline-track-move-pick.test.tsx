// A picked clip with its keyframe rows open, dragged onto another track, stays picked there and its new track shows its
// keyframe rows; one undo puts the clip, the pick and the rows back on its first track (#2460). On the web target, with
// the clip halves off. Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/tracks.tsx as
// compositions/tracks.tsx>` on its default port: nsh test --target web test/timeline-track-move-pick.test.tsx
import { open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const EN = JSON.stringify({ ui: 'en' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a picked clip moved to another track stays picked with its keyframe rows open (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'en',
      width: 1600,
      height: 1200,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.timeline.halves': 'off', 'moga.settings': EN, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'tracks');
    await app.waitFor('id:palette-row-composition:tracks', { timeout: 5000 });
    await app.press('id:palette-row-composition:tracks');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-main/shot-b', { timeout: 10000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    // shot-b (6 to 9 s) picked, its track's values open
    await app.drag('id:timeline-clip-main/shot-b', { x: 0, y: 0 });
    await app.waitFor('id:timeline-open-main', { timeout: 3000 });
    await app.press('id:timeline-open-main');
    await app.waitFor('id:timeline-key-head-main/shot-b-x', { timeout: 10000 });

    // onto the titles track, free from 6 s: picked there, its values open under that track
    const lane = app.layout('id:timeline-clip-main/shot-b')!.y - app.layout('id:timeline-clip-titles/card')!.y;
    await app.drag('id:timeline-clip-main/shot-b', { x: 0, y: -lane });
    await app.waitFor('id:timeline-clip-titles/shot-b', { timeout: 5000 });
    await app.waitFor('id:timeline-key-head-titles/shot-b-x', { timeout: 5000 });
    await app.screenshot(out(`timeline-track-move-pick-${colorScheme}`));

    // one undo: back on the main track, still picked, its values open there
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-main/shot-b', { timeout: 5000 });
    await app.waitFor('id:timeline-key-head-main/shot-b-x', { timeout: 5000 });
  }, 120000);
