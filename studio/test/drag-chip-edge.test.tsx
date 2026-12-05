// What follows a drag stays whole inside the window, on one line: on an iPad-sized window with the tab column at the
// preview's right, a tab held near the window's right edge shows its chip left of the pointer rather than squeezed
// against the edge one character a line; a panel held at the window's right edge says where it goes on one line inside
// the window too. On the headless host (which can hold a drag): nsh test test/drag-chip-edge.test.tsx; the pictures on
// the web target: nsh test --target web test/drag-chip-edge.test.tsx
import { expect, open, test } from 'nsh/test';
import { closePanel, quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const W = 1180;
const H = 820;
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** A picture where the platform draws the app (the web target); the headless host draws nothing to take. */
const shot = (app: App, name: string) => app.screenshot(out(name)).catch(() => undefined);
type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;
const mid = (app: App, sel: string) => {
  const r = box(app, sel);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
/** One line of label-large in a chip: its line and the chip's padding, with room to spare, never a column of characters. */
const ONE_LINE = 48;
const inside = (app: App, sel: string) => {
  const r = box(app, sel);
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.y).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(W);
  expect(r.y + r.height).toBeLessThanOrEqual(H);
  expect(r.height).toBeLessThanOrEqual(ONE_LINE);
  // wider than tall: a chip, not a strip
  expect(r.width).toBeGreaterThan(r.height);
};
const A = 'composition-teaser';
const C = 'composition-teaser-slash';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a dragged tab's chip and a dropped panel's words stay inside an iPad-sized window (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: W,
      height: H,
      colorScheme,
      network: 'live',
      platform: 'macos',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ place: 'right' }) },
    });
    await app.waitFor('id:rail-history', { timeout: 20000 });
    // the headless host starts at its own size: an iPad's, as asked
    await app.setViewport(W, H);
    await quiet(app);
    // 反馈与历史 put away: the preview, with its tab column, reaches the window's right edge, as on the iPad
    await closePanel(app, 'history');
    await app.waitFor(`id:tab-${A}`, { timeout: 20000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'teaser-slash');
    await app.waitFor('id:palette-row-composition:teaser-slash', { timeout: 5000 });
    await app.press('id:palette-row-composition:teaser-slash');
    await app.waitFor(`id:tab-${C}`, { timeout: 10000 });
    await app.wait(500);
    // the column is at the right: hold the second tab over the column's right end, a little down the column
    const column = box(app, 'id:tab-column');
    expect(column.x + column.width).toBeGreaterThan(W - 200);
    const from = mid(app, `id:tab-handle-${C}`);
    await app.dragAndHold(`id:tab-handle-${C}`, { x: W - 6 - from.x, y: 30 });
    await app.waitFor('id:drag-chip', { timeout: 3000 });
    await app.wait(300);
    await shot(app, `drag-chip-edge-tab-${colorScheme}`);
    inside(app, 'id:drag-chip');
    await app.drop();
    await app.wait(300);

    // a panel held at the window's right edge: the room it would take there, and what it says about it, on one line
    const h = mid(app, 'id:handle-chat');
    await app.dragAndHold('id:handle-chat', { x: W - 3 - h.x, y: H / 2 - h.y });
    await app.waitFor('id:drag-chip', { timeout: 3000 });
    await app.wait(300);
    await shot(app, `drag-chip-edge-panel-${colorScheme}`);
    inside(app, 'id:drag-chip');
    if (app.shows('id:drop-label')) {
      const l = box(app, 'id:drop-label');
      expect(l.x + l.width).toBeLessThanOrEqual(W);
      expect(l.height).toBeLessThanOrEqual(ONE_LINE);
    }
    // let go where nothing moves: back over its own header
    await app.drop();
  }, 90000);
