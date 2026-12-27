// A clip slipped (docs/decisions/timeline.md §5): Alt-drag on a clip that plays a source (here the
// video of the seed's street) keeps it in place and shows how far its source moved while held; let go,
// one slip_elements writes its in; one undo puts it back.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `street` it opens. Alt is held only headless: nsh test test/timeline-slip.test.tsx
import { expect, test } from 'nsh/test';
import { open } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test(`slip a clip that plays a source`, async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    // headless the app believes it is on an iPad unless told: a desktop, with a mouse and keys
    storage: { 'moga.settings': ZH },
  });
  // headless there is no stage page: the rail is enough
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.film('street');
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-track-number-v1', { timeout: 10000 });
  await app.waitFor('id:timeline-clip-v1/street', { timeout: 10000 });
  const before = app.layout('id:timeline-clip-v1/street')!;
  const lengthOf = 3; // seconds of the source `street` plays
  // held with Alt, half a second to the right: it stays, and says how far its source moved
  await app.keyboard.down('alt');
  await app.dragAndHold('id:timeline-clip-v1/street', { x: before.width / lengthOf / 2, y: 0 });
  await app.waitFor('id:timeline-slip-v1/street', { timeout: 3000 });
  expect(Math.abs(app.layout('id:timeline-clip-v1/street')!.x - before.x)).toBeLessThan(2);
  expect(app.texts().some((t) => /^滑动 \+0\.5\d? 秒$/.test(t))).toBe(true);
  await app.drop();
  await app.keyboard.up('alt');
  // written: the snack bar of a write would say a refusal; the clip stays where it was
  await app.waitFor('id:timeline-slip-v1/street', { state: 'gone', timeout: 5000 });
  await app.wait(1500);
  expect(Math.abs(app.layout('id:timeline-clip-v1/street')!.x - before.x)).toBeLessThan(2);
  expect(app.texts().some((t) => /would|refused|拒绝/.test(t))).toBe(false);
  await app.keyboard.press('mod+z');
  await app.wait(1500);
}, 120000);
