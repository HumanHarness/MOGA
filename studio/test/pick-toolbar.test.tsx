// A pick shows a small toolbar, and nothing else (docs/decisions/feedback.md#pick-toolbar): picked on the timeline it
// sits by where the hand let go, picked on the frame under the picked box, which it follows when the box is dragged;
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
  test(`picked on the frame, the toolbar sits under the picked box and keeps out of the way of a drag (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'intro');
    await app.waitFor('id:palette-row-composition:intro', { timeout: 5000 });
    await app.press('id:palette-row-composition:intro');
    await app.waitFor('id:tab-composition-intro', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-headline', { timeout: 10000 });
    await app.press('id:element-row-headline');
    await app.waitFor('id:picked-box-headline', { timeout: 10000 });
    await app.wait(800);
    // pressed on the frame, on the headline: the toolbar under its box (over it when there is no room), not on it
    await app.press('id:picked-box-headline');
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.wait(600);
    const box = app.layout('id:picked-box-headline')!;
    const bar = app.layout('id:pick-toolbar')!;
    expect(bar.y >= box.y + box.height || bar.y + bar.height <= box.y).toBe(true);
    expect(Math.abs(bar.x + bar.width / 2 - (box.x + box.width / 2))).toBeLessThan(bar.width / 2 + 8);
    await app.screenshot(out(`pick-toolbar-frame-${colorScheme}`));
    // dragged, the box moves (the toolbar keeps out of the way meanwhile); let go, the toolbar is back under it
    await app.drag('id:picked-box-headline', { x: 120, y: 0 });
    await app.waitUntil(() => Math.abs(app.layout('id:picked-box-headline')!.x - box.x - 120) < 10, { timeout: 15000 });
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    await app.wait(400);
    const moved = app.layout('id:picked-box-headline')!;
    const again = app.layout('id:pick-toolbar')!;
    expect(Math.abs(again.x + again.width / 2 - (moved.x + moved.width / 2))).toBeLessThan(again.width / 2 + 8);
    await app.keyboard.press('mod+z');
  });
