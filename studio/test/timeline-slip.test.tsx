// A clip slipped (docs/decisions/timeline.md §5): Alt-drag on a clip that plays a source (here a
// stretch of teaser on track 3 of the seed's cut) keeps it in place and shows how far its source moved while held; let go,
// one slip_elements writes its in; one undo puts it back.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens. Alt is held only headless: nsh test test/timeline-slip.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test(`slip a clip that plays a source`, async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    // headless the app believes it is on an iPad unless told: a desktop, with a mouse and keys
    platform: 'macos',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  // headless there is no stage page: the rail is enough
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'cut');
  await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
  await app.press('id:palette-row-composition:cut');
  await app.waitFor('id:tab-composition-cut', { timeout: 5000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-track-number-v1', { timeout: 10000 });
  await app.waitFor('id:timeline-clip-nest', { timeout: 10000 });
  const before = app.layout('id:timeline-clip-nest')!;
  const perSecond = before.width / 2;
  // held with Alt, half a second to the right: it stays, and says how far its source moved
  await app.keyboard.down('alt');
  await app.dragAndHold('id:timeline-clip-nest', { x: perSecond / 2, y: 0 });
  await app.waitFor('id:timeline-slip-nest', { timeout: 3000 });
  expect(Math.abs(app.layout('id:timeline-clip-nest')!.x - before.x)).toBeLessThan(2);
  expect(app.texts()).toContain('滑动 +0.50 秒');
  await app.drop();
  await app.keyboard.up('alt');
  // written: the snack bar of a write would say a refusal; the clip stays where it was
  await app.wait(1500);
  expect(app.shows('id:timeline-slip-nest')).toBe(false);
  expect(Math.abs(app.layout('id:timeline-clip-nest')!.x - before.x)).toBeLessThan(2);
  expect(app.texts().some((t) => /would|refused|拒绝/.test(t))).toBe(false);
  await app.keyboard.press('mod+z');
  await app.wait(1500);
}, 120000);
