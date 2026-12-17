// The camera panel on the web target: off until Settings turns it on, then a panel with the camera's live picture,
// fitted to the panel whole at its own aspect, its controls in the header (zoom, fill, mirror, the choice of camera). With fill on, it is cropped to the body.
// Zoomed in, the picture fills the panel's body and a drag moves it with the pointer, mirrored or not, never past its
// edge. Light and dark pictures land in out/studio-nsh/camera-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/camera.test.tsx, with a `google-chrome`
// first on the PATH that adds Chrome's fake camera (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`):
// headless Chrome has none.
import { expect, open, test } from 'nsh/test';
import { dragTo } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`camera panel ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.ask-analytics': 'off' },
    });
    await app.waitFor('id:rail', { timeout: 15000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.wait(500);
    await app.screenshot(out(`camera-setting-${colorScheme}`));
    await app.press('id:settings-camera-on');
    await app.waitFor('id:camera-feed', { timeout: 10000 });
    await app.waitFor('id:rail-camera', { timeout: 5000 });
    await app.wait(3000);
    const more = 'id:header-more-camera';
    const menu = 'id:header-menu-camera';
    const reveal = async (id: string) => {
      if (!app.shows(id)) {
        await app.press(more);
        await app.waitFor(id);
      }
    };
    const close = async () => {
      if (app.shows(menu)) {
        await app.keyboard.press('escape');
        await app.waitUntil(() => !app.shows(menu));
      }
    };
    const act = async (id: string) => {
      await reveal(id);
      await app.press(id);
      await close();
    };
    const panel = app.layout('id:panel-camera')!;
    const tile = app.layout('id:camera-feed')!;
    for (const id of ['camera-device', 'camera-mirror', 'camera-zoom-in', 'camera-zoom-out']) {
      const visible = app.shows('id:' + id);
      await reveal('id:' + id);
      const b = app.layout('id:' + id)!;
      const box = visible ? panel : app.layout(menu)!;
      expect(b.x >= box.x && b.x + b.width <= box.x + box.width).toBe(true);
      expect(b.y >= box.y && b.y + b.height <= (visible ? tile.y : box.y + box.height)).toBe(true);
      await close();
    }
    await reveal('id:camera-zoom-in');
    expect(app.shows('label:1×')).toBe(true);
    await close();
    await app.screenshot(out(`camera-panel-${colorScheme}`));

    // dragged by its handle to the window's right edge: a tall, narrow column, and the picture still whole in it
    const area = app.layout('id:layout')!;
    await dragTo(app, 'id:handle-camera', { x: area.x + area.width - 6, y: area.y + area.height / 2 });
    await app.wait(2000);
    const feed = app.layout('id:camera-feed')!;
    const room = app.layout('id:panel-camera')!;
    expect(feed.width).toBeLessThan(room.width + 1);
    expect(Math.round((feed.width / feed.height) * 3)).toBe(4);
    await app.screenshot(out(`camera-moved-${colorScheme}`));

    // zoomed in, the picture is cut to the whole body (taller than the 4:3 tile was) and covers it
    await act('id:camera-zoom-in');
    await act('id:camera-zoom-in');
    await app.wait(300);
    await reveal('id:camera-zoom-in');
    expect(app.shows('label:2×')).toBe(true);
    await close();
    const mask = app.layout('id:camera-feed')!;
    expect(mask.height).toBeGreaterThan(feed.height + 1);
    const covers = () => {
      const p = app.layout('id:camera-picture')!;
      expect(p.x).toBeLessThan(mask.x + 1);
      expect(p.y).toBeLessThan(mask.y + 1);
      expect(p.x + p.width).toBeGreaterThan(mask.x + mask.width - 1);
      expect(p.y + p.height).toBeGreaterThan(mask.y + mask.height - 1);
      return p;
    };
    const before = covers();
    await app.screenshot(out(`camera-zoomed-${colorScheme}`));

    // a drag moves the picture with the pointer, mirrored (the default) or not; in this tall column the picture is
    // just as tall as the body, so it only moves sideways
    expect(Math.round(before.height)).toBe(Math.round(mask.height));
    await app.drag('id:camera-pan', { x: 40, y: 30 });
    await app.wait(200);
    const dragged = covers();
    expect(Math.round(dragged.x - before.x)).toBe(40);
    expect(Math.round(dragged.y - before.y)).toBe(0);
    await act('id:camera-mirror');
    await app.wait(200);
    const flipped = covers();
    await app.drag('id:camera-pan', { x: 40, y: 0 });
    await app.wait(200);
    expect(Math.round(covers().x - flipped.x)).toBe(40);
    // dragged far, it stops at the picture's edge: the body stays covered
    await app.drag('id:camera-pan', { x: 2000, y: 2000 });
    await app.wait(200);
    const edge = covers();
    expect(Math.round(edge.x)).toBe(Math.round(mask.x));
    expect(Math.round(edge.y)).toBe(Math.round(mask.y));
    await act('id:camera-mirror');

    // back out to 1×: the whole picture again, nothing to drag
    await act('id:camera-zoom-out');
    await act('id:camera-zoom-out');
    await app.wait(300);
    await reveal('id:camera-zoom-in');
    expect(app.shows('label:1×')).toBe(true);
    await close();
    expect(Math.round((app.layout('id:camera-feed')!.width / app.layout('id:camera-feed')!.height) * 3)).toBe(4);

    // fill: at 1× the picture is cropped to the tall column and fills it; the crop pans sideways, never past an edge
    const tile1 = app.layout('id:camera-feed')!;
    await act('id:camera-fit');
    await app.wait(300);
    const body = app.layout('id:camera-feed')!;
    expect(body.height).toBeGreaterThan(tile1.height + 1);
    const p0 = app.layout('id:camera-picture')!;
    expect(Math.round(p0.height)).toBe(Math.round(body.height));
    expect(p0.width).toBeGreaterThan(body.width + 1);
    await app.screenshot(out(`camera-fill-${colorScheme}`));
    await app.drag('id:camera-pan', { x: -3000, y: 0 });
    await app.wait(200);
    const p1 = app.layout('id:camera-picture')!;
    expect(Math.round(p1.x + p1.width)).toBe(Math.round(body.x + body.width));
    await act('id:camera-fit');
    await app.wait(300);
    expect(Math.round(app.layout('id:camera-feed')!.height)).toBe(Math.round(tile1.height));

    // the choice of camera is a menu of the header's switch, each camera an icon and its name
    await reveal('id:camera-device');
    await app.press('id:camera-device');
    await app.wait(300);
    await app.screenshot(out(`camera-devices-${colorScheme}`));
  }, 120000);
}
