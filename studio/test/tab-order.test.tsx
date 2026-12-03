// The open tabs move the way a panel's tabs move in their header: a tab dragged along the strip shows a bar where it
// goes in and the chip under the pointer, and lands there. The timeline's header and the preview's show the one order.
// Real drags on the web target (the headless host's drag scrolls the strip instead); it cannot hold a drag, so
// tab-drag-shot.tsx's keys hold one for the pictures. nsh test --target web test/tab-order.test.tsx
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const rec = (scheme: string, k: number) => `../out/studio-nsh/tab-order-rec-${scheme}-${String(k).padStart(3, '0')}.png`;

type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;
const mid = (app: App, sel: string) => {
  const r = box(app, sel);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const order = (app: App, ids: string[]) => [...ids].sort((a, b) => box(app, `id:${a}`).x - box(app, `id:${b}`).x);
const A = 'tab-composition-teaser';
const B = 'tab-asset-ctaButton';
const C = 'tab-composition-teaser-slash';

async function openFromPalette(app: App, q: string, row: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', q);
  await app.press(`id:palette-row-${row}`);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`a tab dragged along the strip moves there, in both headers (${colorScheme})`, async () => {
    const app = await open('./tab-drag-shot.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await openFromPalette(app, 'ctaButton', 'asset:ctaButton');
    await app.waitFor(`id:${B}`, { timeout: 10000 });
    await openFromPalette(app, 'teaser-slash', 'composition:teaser-slash');
    await app.waitFor(`id:${C}`, { timeout: 10000 });
    await app.wait(1500);
    expect(order(app, [A, B, C])).toEqual([A, B, C]);
    await app.screenshot(out(`tab-order-before-${colorScheme}`));

    // frames of a recording: the last tab picked up and carried left, the bar moving between the tabs, let go first
    await app.keyboard.press('f6');
    await app.waitFor('id:drag-chip', { timeout: 3000 });
    for (let k = 0; k < 8; k++) {
      await app.wait(150);
      await app.screenshot(rec(colorScheme, k));
      await app.keyboard.press('f8');
    }
    await app.keyboard.press('f7');
    await app.wait(400);
    await app.screenshot(rec(colorScheme, 8));
    expect(order(app, [A, B, C])).toEqual([C, A, B]);
    // put back for the pictures
    const back = box(app, `id:${B}`);
    const c0 = mid(app, 'id:tab-handle-composition-teaser-slash');
    await app.drag('id:tab-handle-composition-teaser-slash', { x: back.x + back.width - 8 - c0.x, y: 0 });
    await app.wait(500);
    expect(order(app, [A, B, C])).toEqual([A, B, C]);

    // held: the last tab over the first one's left half
    await app.keyboard.press('f9');
    await app.waitFor('id:drop-bar', { timeout: 3000 });
    await app.waitFor('id:drag-chip');
    await app.screenshot(out(`tab-order-drag-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(200);
    // let go there: it goes in first
    const first = box(app, `id:${A}`);
    const from = mid(app, `id:tab-handle-composition-teaser-slash`);
    await app.drag('id:tab-handle-composition-teaser-slash', { x: first.x + 8 - from.x, y: 0 });
    await app.wait(500);
    expect(order(app, [A, B, C])).toEqual([C, A, B]);
    await app.screenshot(out(`tab-order-after-${colorScheme}`));

    // the timeline put away: the tabs sit in the preview's header in the same order, and drag there too
    await closePanel(app, 'timeline');
    await app.wait(500);
    expect(order(app, [A, B, C])).toEqual([C, A, B]);
    await app.keyboard.press('f10');
    await app.waitFor('id:drop-bar', { timeout: 3000 });
    await app.screenshot(out(`tab-order-preview-drag-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(200);
    const last = box(app, `id:${B}`);
    const c = mid(app, 'id:tab-handle-composition-teaser-slash');
    await app.drag('id:tab-handle-composition-teaser-slash', { x: last.x + last.width - 8 - c.x, y: 0 });
    await app.wait(500);
    expect(order(app, [A, B, C])).toEqual([A, B, C]);
    await app.screenshot(out(`tab-order-preview-after-${colorScheme}`));
    await app.press('id:rail-timeline');
  }, 120000);
