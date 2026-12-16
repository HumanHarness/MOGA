// A pick shows a small toolbar, and nothing else (docs/decisions/feedback.md#pick-toolbar): picked on the timeline it
// sits by where the hand let go, picked on the frame under the picked box (never under the hand);
// its 批注 (C) opens the words on what is picked, Esc closes them and leaves the pick, Esc again lets the pick go.
// nsh test --target web test/pick-toolbar.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a pick shows its toolbar by the hand; 批注 opens the words (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
    await app.wait(600);
    // a clip picked on the timeline
    await app.drag('id:timeline-clip-intro', { x: 0, y: 0 });
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    // nothing else opens on a pick
    expect(app.shows('id:selection-toolbar')).toBe(false);
    // next to where the hand let go: the middle of the clip
    const hand = app.layout('id:timeline-clip-intro')!;
    const bar = app.layout('id:pick-toolbar')!;
    const [hx, hy] = [hand.x + hand.width / 2, hand.y + hand.height / 2];
    expect(Math.abs(bar.x + bar.width / 2 - hx)).toBeLessThan(bar.width / 2 + 24);
    expect(Math.min(Math.abs(bar.y - hy), Math.abs(bar.y + bar.height - hy))).toBeLessThan(48);
    expect(app.shows('id:pick-comment')).toBe(true);
    expect(app.shows('id:pick-quote')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`pick-toolbar-${colorScheme}`));

    // C: the words on the pick, in place of the pick toolbar
    await app.keyboard.press('c');
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    expect(app.shows('id:pick-toolbar')).toBe(false);
    expect(app.shows('id:toolbar-draft')).toBe(true);
    // Esc closes the words, and what is picked stays picked
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:selection-toolbar'), { timeout: 3000 });
    await app.waitFor('id:pick-toolbar', { timeout: 3000 });
    // 批注 pressed opens them as C does
    await app.press('id:pick-comment');
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.waitFor('id:pick-toolbar', { timeout: 3000 });
    // Esc again lets the pick go
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:pick-toolbar'), { timeout: 3000 });
    expect(app.shows('id:selection-toolbar')).toBe(false);
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`picked on the frame, the toolbar sits under the picked box, not on it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(800);
    // pressed in the frame's middle: what is there is picked, and the toolbar is off the hand and by the picked box
    const frame = app.layout('id:inspector')!;
    await app.drag('id:inspector', { x: 0, y: 0 });
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.wait(600);
    const bar = app.layout('id:pick-toolbar')!;
    const [hx, hy] = [frame.x + frame.width / 2, frame.y + frame.height / 2];
    expect(hx >= bar.x && hx <= bar.x + bar.width && hy >= bar.y && hy <= bar.y + bar.height).toBe(false);
    // under the picked box (the whole frame here), else over it
    expect(bar.y >= frame.y + frame.height - 2 || bar.y + bar.height <= frame.y + 2).toBe(true);
    await app.screenshot(out(`pick-toolbar-frame-${colorScheme}`));
  });
