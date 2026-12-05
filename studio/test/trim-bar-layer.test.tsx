// The trim strip under the play bar stays on the bar's track: in a layer's tab (the bar covers that element's stretch
// only) a picked composition element that runs past the bar is drawn to the track's end, its handle off the bar is
// not drawn, and nothing spills under the comment button or out of the preview. Pictures land in
// out/studio-nsh/trim-bar-layer-*.png, at iPad size.
// Against a running `moga serve` on its default port whose project's `main` holds an inline composition `panel`
// (2–5 s) with a composition element `tiles` (2–9 s on main's clock, 640×640 at the centre):
// nsh test --target web test/trim-bar-layer.test.tsx
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the trim strip stays on the bar in a layer's tab (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1180,
      height: 820,
      colorScheme,
      network: 'live',
      // the toolbar kept at the window's top, out of the play bar's way (clamped inside the window)
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 200 }),
        'moga.toolbar-at': JSON.stringify({ x: 0, b: 4000 }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    // the preview with the window to itself, as on a tablet
    for (const id of ['chat', 'history']) if (app.shows(`id:handle-${id}`)) await closePanel(app, id);
    // the inline composition's own tab: the bar runs over 2–5 s
    await app.waitFor('id:element-open-panel', { timeout: 10000 });
    await app.press('id:element-open-panel');
    await app.wait(1500);
    // what is drawn in the middle of the frame at 3 s: the composition element, which runs to 9 s
    await app.clear('id:clock');
    await app.type('id:clock', '3');
    await app.submit('id:clock');
    await app.wait(400);
    await app.drag('id:inspector', { x: 0, y: 0 });
    await app.wait(2500);
    await app.screenshot(out(`dbg-${colorScheme}`));
    await app.waitFor('id:trim-bar', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`trim-bar-layer-${colorScheme}`));

    const bar = app.layout('id:playbar')!;
    const strip = app.layout('id:trim-bar')!;
    const right = bar.x + bar.width;
    expect(strip.x).toBeGreaterThanOrEqual(bar.x - 1);
    expect(strip.x + strip.width).toBeLessThanOrEqual(right + 1);
    // its start is on the bar; its end is past it, so that handle is not drawn
    const start = app.layout('id:trim-start')!;
    expect(start.x + start.width / 2).toBeGreaterThanOrEqual(bar.x - 1);
    expect(start.x + start.width / 2).toBeLessThanOrEqual(right + 1);
    expect(app.shows('id:trim-end')).toBe(false);
    const span = app.layout('id:trim-span')!;
    expect(span.x + span.width).toBeLessThanOrEqual(right + 1);
  }, 120000);
