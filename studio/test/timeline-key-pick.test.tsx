// Keyframes picked together on the timeline panel's key rows: Scale's and X's diamonds, the second pressed with Shift
// held, float a toolbar over them (their ease and delete); a drag of one moves both, and the toolbar's delete takes both
// out. Keys held down run headless only: nsh test test/timeline-key-pick.test.tsx, against a running `moga serve` with
// the seeded demo (node scripts/studio-seed.ts), whose `teaser` is open (it undoes what it wrote). Headless draws no
// pictures.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('two keyframes picked float a toolbar, move together and go together', async () => {
  const app = await open('../App.tsx', {
    width: 1600,
    height: 1000,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:clock', { timeout: 20000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
  // the playhead in intro, about 1 s; a keyframe on Scale there, and on X a little later
  const ruler = app.layout('id:timeline-ruler')!;
  await app.drag('id:timeline-ruler', { x: -ruler.width * 0.4 });
  await app.press('id:timeline-open-intro');
  await app.waitFor('id:timeline-key-toggle-intro-scale', { timeout: 10000 });
  await app.press('id:timeline-key-toggle-intro-scale');
  await app.waitFor('id:timeline-key-intro-scale-0', { timeout: 10000 });
  await app.drag('id:timeline-ruler', { x: 30 });
  await app.press('id:timeline-key-toggle-intro-x');
  await app.waitFor('id:timeline-key-intro-x-0', { timeout: 10000 });
  await app.wait(600);
  expect(app.layout('id:timeline-key-toolbar')).toBeNull();
  // a press picks Scale's; Shift adds X's
  await app.drag('id:timeline-key-intro-scale-0', { x: 1 });
  await app.keyboard.down('Shift');
  await app.drag('id:timeline-key-intro-x-0', { x: 1 });
  await app.keyboard.up('Shift');
  await app.waitFor('id:timeline-key-toolbar', { timeout: 3000 });
  // a drag of one moves both, one change
  const s0 = app.layout('id:timeline-key-intro-scale-0')!;
  const x0 = app.layout('id:timeline-key-intro-x-0')!;
  await app.drag('id:timeline-key-intro-scale-0', { x: 60 });
  await app.wait(2000);
  expect(Math.abs(app.layout('id:timeline-key-intro-scale-0')!.x - s0.x - 60)).toBeLessThan(12);
  expect(Math.abs(app.layout('id:timeline-key-intro-x-0')!.x - x0.x - 60)).toBeLessThan(12);
  // the toolbar's delete takes both out
  await app.press('id:timeline-key-delete');
  await app.wait(2000);
  expect(app.layout('id:timeline-key-intro-scale-0')).toBeNull();
  expect(app.layout('id:timeline-key-intro-x-0')).toBeNull();
  for (let i = 0; i < 4; i++) {
    await app.keyboard.press('mod+z');
    await app.wait(1500);
  }
  expect(app.layout('id:timeline-keys-intro')).toBeNull();
}, 120000);
