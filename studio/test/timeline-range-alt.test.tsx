// Held keys need the headless runner. With the same seed as timeline-range (--timeline-layers):
// nsh test test/timeline-range-alt.test.tsx
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

test('Alt across a clip picks the stretch alone', async () => {
  const app = await open('../App.tsx', {
    width: 1600,
    height: 1000,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
  });
  await openTimeline(app, 'timed');
  const row = app.layout('id:timeline-row-intro')!;
  const clip = app.layout('id:timeline-clip-intro')!;
  const mid = row.x + row.width / 2;
  const end = clip.x + clip.width;
  expect(end).toBeLessThan(mid - 48);
  await app.keyboard.down('Alt');
  await app.drag('id:timeline-row-intro', { x: end - 24 - mid, y: row.height });
  await app.keyboard.up('Alt');
  await app.waitFor('id:pick-loop', { timeout: 3000 });
  const band = app.layout('id:timeline-lanes-work-area')!;
  expect(Math.abs(band.x + band.width - mid)).toBeLessThan(12);
  expect(Math.abs(band.x - (end - 24))).toBeLessThan(12);
}, 60000);
