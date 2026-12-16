// Pictures of where feedback can start today, on the desktop's own engine (wgpu), for the design review of the pick box
// and the pick toolbar (docs/decisions/feedback.md#pick-toolbar): an element picked on the frame (its tinted box, the
// transform box's handles, the pick toolbar), two picked, 批注 opened on them, a keyframe picked, a stretch marked with
// I and O, and C with nothing picked. Pictures land in out/feedback-pick/.
// Against a running `moga serve` on its default port with the demo seeded (node scripts/studio-seed.ts):
//   cd studio && nsh test --target macos test/feedback-pick-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/feedback-pick/${name}.png`;

test('where feedback can start: picks on the frame, the timeline and the ruler', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
  await app.wait(800);
  const reset = async () => {
    for (let i = 0; i < 3; i++) await app.keyboard.press('escape');
    await app.wait(400);
  };

  // 1. one element picked: its box on the frame, the transform box, the pick toolbar
  await app.press('id:element-row-headline');
  await app.waitFor('id:picked-box-headline', { timeout: 10000 });
  await app.waitFor('id:pick-toolbar', { timeout: 5000 });
  await app.wait(800);
  await app.screenshot(out('1-frame-pick'));

  // 2. a second one with Shift
  await app.keyboard.down('Shift');
  await app.press('id:element-row-sub');
  await app.keyboard.up('Shift');
  await app.wait(800);
  await app.screenshot(out('2-multi-pick'));

  // 3. 批注 (C) on the pick: the words
  await app.keyboard.press('c');
  await app.waitFor('id:selection-toolbar', { timeout: 5000 });
  await app.wait(500);
  await app.screenshot(out('3-words-on-pick'));
  await reset();

  // 4. a keyframe picked on the timeline (made for the picture, taken back after)
  const ruler = app.layout('id:timeline-ruler')!;
  await app.drag('id:timeline-ruler', { x: -ruler.width * 0.4 });
  await app.press('id:timeline-open-intro');
  await app.waitFor('id:timeline-key-head-intro-scale', { timeout: 10000 });
  await app.press('id:timeline-key-toggle-intro-scale');
  await app.waitFor('id:timeline-key-intro-scale-0', { timeout: 10000 });
  await app.wait(600);
  await app.drag('id:timeline-key-intro-scale-0', { x: 0, y: 0 });
  await app.waitFor('id:pick-toolbar', { timeout: 5000 }).catch(() => console.log('no pick toolbar on a keyframe'));
  await app.wait(500);
  await app.screenshot(out('4-key-pick'));
  await reset();
  await app.keyboard.press('mod+z');
  await app.wait(800);

  // 5. a stretch marked with I and O, nothing else picked
  await app.keyboard.press('home');
  await app.keyboard.press('i');
  await app.drag('id:timeline-ruler', { x: ruler.width * 0.15 });
  await app.keyboard.press('o');
  await app.waitFor('id:pick-toolbar', { timeout: 5000 }).catch(() => console.log('no pick toolbar on a stretch'));
  await app.wait(500);
  await app.screenshot(out('5-range-pick'));
  await reset();

  // 6. C with nothing picked: the frame at the playhead
  await app.keyboard.press('c');
  await app.wait(800);
  await app.screenshot(out('6-nothing-picked-c'));
  await reset();
}, 180000);
