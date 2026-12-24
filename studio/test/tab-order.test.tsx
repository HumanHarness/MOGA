// The open tabs move the way a panel's tabs move in their header: a tab dragged down the column at the preview's side
// shows a bar where it goes in and the chip under the pointer, and lands there (tab-drag.test.tsx holds the drags).
// Real drags on the web target; it cannot hold a drag, so tab-drag-shot.tsx's keys hold one for the pictures.
// nsh test --target web test/tab-order.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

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
const order = (app: App, ids: string[]) => [...ids].sort((a, b) => box(app, `id:${a}`).y - box(app, `id:${b}`).y);
const A = 'tab-tsx-compositions/cut.tsx';
const B = 'tab-tsx-compositions/street.tsx';
const C = 'tab-tsx-compositions/teaser-slash.tsx';

for (const colorScheme of THEMES)
  test(`a tab dragged down the column moves there (${colorScheme})`, async () => {
    const app = await open('./tab-drag-shot.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.staged({ timeout: 30000 });
    // in a headless browser the page's first click only wakes it: spend it on the conversation's switch
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.film('street');
    await app.film('teaser-slash');
    await app.wait(1500);
    expect(order(app, [A, B, C])).toEqual([A, B, C]);
    await app.screenshot(out(`tab-order-before-${colorScheme}`));

    // frames of a recording: the last tab picked up and carried up, the bar moving between the tabs, let go first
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
    const c0 = mid(app, 'id:tab-handle-tsx-compositions/teaser-slash.tsx');
    await app.drag('id:tab-handle-tsx-compositions/teaser-slash.tsx', { x: 0, y: back.y + back.height - 8 - c0.y });
    await app.wait(500);
    expect(order(app, [A, B, C])).toEqual([A, B, C]);

    // held: the last tab over the first one's top half
    await app.keyboard.press('f9');
    await app.waitFor('id:drop-bar', { timeout: 3000 });
    await app.waitFor('id:drag-chip');
    await app.screenshot(out(`tab-order-drag-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(200);
    // let go there: it goes in first
    const first = box(app, `id:${A}`);
    const from = mid(app, `id:tab-handle-tsx-compositions/teaser-slash.tsx`);
    await app.drag('id:tab-handle-tsx-compositions/teaser-slash.tsx', { x: 0, y: first.y + 8 - from.y });
    await app.wait(500);
    expect(order(app, [A, B, C])).toEqual([C, A, B]);
    await app.screenshot(out(`tab-order-after-${colorScheme}`));
  }, 120000);
