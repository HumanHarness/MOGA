// The preview's canvas (preview-view.ts, #1760): the wheel scrolls it up and down, Shift + wheel across, Ctrl + wheel
// zooms it about the pointer; the chip says how far and 适合 puts the frame back fitted; the canvas zoom menu reads
// as After Effects' and the hand tool moves the canvas with a drag. What is drawn over the frame
// (stage-zoomed) moves and grows with it, and the canvas still takes presses around the frame.
// Headless (the wheel): nsh test test/preview-canvas.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('the wheel moves the canvas, Ctrl + wheel zooms it, and 适合 puts the frame back', async () => {
  const app = await open('../App.tsx', {
    width: 1600,
    height: 1000,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  const clock = app.value('id:clock');
  const fitted = app.layout('id:stage-zoomed')!;
  const canvas = app.layout('id:stage-canvas')!;
  // the canvas is the whole room; the frame on it
  expect(canvas.width >= fitted.width).toBe(true);

  // down: the canvas moves up, the frame with it; time stays
  await app.wheel('id:inspector', { y: 60 });
  await app.waitUntil(() => Math.abs(app.layout('id:stage-zoomed')!.y - (fitted.y - 60)) < 1, { timeout: 3000 });
  expect(app.layout('id:stage-zoomed')!.x).toBe(fitted.x);
  expect(app.value('id:clock')).toBe(clock);
  // Shift: across
  await app.keyboard.down('shift');
  await app.wheel('id:inspector', { y: 40 });
  await app.keyboard.up('shift');
  await app.waitUntil(() => Math.abs(app.layout('id:stage-zoomed')!.x - (fitted.x - 40)) < 1, { timeout: 3000 });

  // Ctrl: out, so the canvas shows around the frame
  await app.keyboard.down('control');
  await app.wheel('id:inspector', { y: 200 });
  await app.keyboard.up('control');
  await app.waitUntil(() => app.layout('id:stage-zoomed')!.width < fitted.width * 0.6, { timeout: 3000 });
  expect(app.value('id:clock')).toBe(clock);
  // the frame's own box (the stage) shrinks with it: the stage draws only the frame
  expect(Math.abs(app.layout('id:stage-mask')!.width - app.layout('id:stage-zoomed')!.width) <= 1).toBe(true);

  // with the pointer over the preview, the chip says how far, and 适合 puts the frame back fitted
  await app.hover('id:inspector');
  await app.waitFor('id:zoom-level', { timeout: 3000 });
  await app.press('id:zoom-fit');
  await app.waitUntil(
    () => {
      const z = app.layout('id:stage-zoomed')!;
      return Math.abs(z.x - fitted.x) < 1 && Math.abs(z.y - fitted.y) < 1 && Math.abs(z.width - fitted.width) < 1;
    },
    { timeout: 3000 },
  );

  // the header's zoom reads as After Effects' (the film's own pixels): 50 % is twice 25 %
  await app.press('id:zoom-menu');
  await app.press('id:zoom-menu-50');
  await app.wait(300);
  const half = app.layout('id:stage-zoomed')!.width;
  await app.press('id:zoom-menu');
  await app.press('id:zoom-menu-25');

  await app.waitUntil(() => Math.abs(app.layout('id:stage-zoomed')!.width - half / 2) < 1, { timeout: 3000 });
  expect(app.texts()).toContain('25%');

  // the hand tool: a drag on the canvas moves it, and picks nothing
  await app.press('id:camera-tool-hand');
  const before = app.layout('id:stage-zoomed')!;
  await app.drag('id:preview-hand', { x: 50, y: 30 });
  await app.waitUntil(() => Math.abs(app.layout('id:stage-zoomed')!.x - (before.x + 50)) < 1, { timeout: 3000 });
  expect(app.shows('id:toolbar-picked')).toBe(false);
  await app.press('id:camera-tool-select');

  // Shift + 1 fits it again
  await app.keyboard.press('shift+1');
  await app.waitUntil(() => Math.abs(app.layout('id:stage-zoomed')!.width - fitted.width) < 1, { timeout: 3000 });
}, 60000);
