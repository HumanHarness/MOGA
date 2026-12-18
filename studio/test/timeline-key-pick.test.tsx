// Keyframes picked together on the timeline panel's key rows: Scale's and X's diamonds, the second pressed with Shift
// held, float a toolbar over them (their ease and delete); a drag of one moves both, and the toolbar's delete takes both
// out; with Alt the drag copies them. Keys held down run headless only: nsh test test/timeline-key-pick.test.tsx, against a running `moga serve` with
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
  expect(app.layout('id:timeline-key-delete')).toBeNull();
  // a press picks Scale's; Shift adds X's
  await app.drag('id:timeline-key-intro-scale-0', { x: 1 });
  await app.keyboard.down('Shift');
  await app.drag('id:timeline-key-intro-x-0', { x: 1 });
  await app.keyboard.up('Shift');
  await app.waitFor('id:timeline-key-delete', { timeout: 3000 });
  // a drag of one moves both, one change
  const s0 = app.layout('id:timeline-key-intro-scale-0')!;
  const x0 = app.layout('id:timeline-key-intro-x-0')!;
  await app.drag('id:timeline-key-intro-scale-0', { x: 60 });
  await app.wait(2000);
  expect(Math.abs(app.layout('id:timeline-key-intro-scale-0')!.x - s0.x - 60)).toBeLessThan(12);
  expect(Math.abs(app.layout('id:timeline-key-intro-x-0')!.x - x0.x - 60)).toBeLessThan(12);
  // with Alt the drag copies both, the ones dragged from staying; the copies are picked then, and the toolbar's delete
  // takes them out
  await app.keyboard.down('Alt');
  await app.drag('id:timeline-key-intro-scale-0', { x: 60 });
  await app.keyboard.up('Alt');
  await app.waitFor('id:timeline-key-intro-scale-1', { timeout: 5000 });
  await app.waitFor('id:timeline-key-intro-x-1', { timeout: 5000 });
  expect(Math.abs(app.layout('id:timeline-key-intro-scale-0')!.x - s0.x - 60)).toBeLessThan(12);
  expect(Math.abs(app.layout('id:timeline-key-intro-scale-1')!.x - s0.x - 120)).toBeLessThan(12);
  const toolbar = app.layout('id:pick-toolbar')!;
  expect(toolbar.y >= 0 && toolbar.y + toolbar.height <= 1000).toBe(true);
  await app.press('id:timeline-key-delete');
  await app.wait(2000);
  expect(app.layout('id:timeline-key-intro-scale-1')).toBeNull();
  expect(app.layout('id:timeline-key-intro-x-1')).toBeNull();
  expect(app.layout('id:timeline-key-intro-scale-0')).not.toBeNull();
  // picked again, the toolbar's delete takes both out
  await app.drag('id:timeline-key-intro-scale-0', { x: 1 });
  await app.keyboard.down('Shift');
  await app.drag('id:timeline-key-intro-x-0', { x: 1 });
  await app.keyboard.up('Shift');
  await app.waitFor('id:timeline-key-delete', { timeout: 3000 });
  await app.press('id:timeline-key-delete');
  await app.wait(2000);
  expect(app.layout('id:timeline-key-intro-scale-0')).toBeNull();
  expect(app.layout('id:timeline-key-intro-x-0')).toBeNull();
  for (let i = 0; i < 6; i++) {
    await app.keyboard.press('mod+z');
    await app.wait(1500);
  }
  expect(app.layout('id:timeline-keys-intro')).toBeNull();
}, 120000);
