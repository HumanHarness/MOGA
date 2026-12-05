// A comment opened on the preview is moved off what is being looked at by its own surface (any part no control takes),
// as the selection toolbar is: dragged, it stays inside the preview and is kept where it was left; once a drag focused
// it the arrow keys move it; it moves the same way over Before and After. nsh test --target web test/said-card-drag.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the seeded teaser's comment on the title (0 – 2.67 s), and a step of the demo's agent to compare
const NOTE = 'label:标题出现太慢';
const STEP = '换成实拍素材、纹理和光效，镜头慢推';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a comment's card is moved by its surface, over the frame and over Before and After (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor(`id:playbar-ticks >> ${NOTE}`, { timeout: 5000 });
    await app.press(`id:playbar-ticks >> ${NOTE}`);
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    await app.wait(300);
    const around = app.layout('id:preview-around')!;
    const card = () => app.layout('id:said-card')!;
    // at first over the frame's foot, in the middle
    const first = card();
    expect(Math.abs(first.x + first.width / 2 - (around.x + around.width / 2)) <= 1).toBe(true);
    expect(around.y + around.height - (first.y + first.height) <= 16).toBe(true);
    await app.screenshot(out(`said-card-${colorScheme}`));

    // its own surface moves it (here the line saying when, no control), never out of the preview, and it is kept there
    await app.drag('id:said-when', { x: -3000, y: -3000 });
    expect(card().x).toBe(around.x);
    expect(card().y).toBe(around.y);
    await app.waitUntil(() => !!app.storage()['moga.said-card-at'], { timeout: 3000 });
    // (the preview here is a little wider than the card: it moves sideways only that far)
    await app.drag('id:said-when', { x: 20, y: 120 });
    expect(card().x).toBe(around.x + 20);
    expect(card().y).toBe(around.y + 120);
    // a control is not a handle: a drag that starts on ✕ leaves the card where it is (and open)
    const kept = card();
    await app.drag('id:said-close', { x: 150, y: 150 });
    expect(app.shows('id:said-card')).toBe(true);
    expect(card().x).toBe(kept.x);
    expect(card().y).toBe(kept.y);
    await app.wait(300);
    await app.screenshot(out(`said-card-moved-${colorScheme}`));

    // from the keyboard: a drag on its surface focused it, and the arrow keys move it on, Shift further
    await app.drag('id:said-when', { x: 0, y: -10 });
    const nudged = card();
    expect(nudged.y).toBe(kept.y - 10);
    await app.keyboard.press('arrowright');
    await app.keyboard.press('shift+arrowup');
    expect(card().x).toBe(nudged.x + 8);
    expect(card().y).toBe(nudged.y - 64);

    // over Before and After the card stays open, where it was left, and moves the same way
    const there = card();
    await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 10000 });
    await app.press(`text:${STEP}`);
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.waitFor('id:said-card', { timeout: 5000 });
    await app.wait(1500);
    const inCompare = app.layout('id:preview-around')!;
    expect(card().x - inCompare.x).toBe(there.x - around.x);
    await app.drag('id:said-when', { x: 3000, y: 3000 });
    expect(card().x + card().width).toBe(inCompare.x + inCompare.width);
    expect(card().y + card().height).toBe(inCompare.y + inCompare.height);
    await app.wait(300);
    await app.screenshot(out(`said-card-compare-${colorScheme}`));
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });
  }, 90000);
