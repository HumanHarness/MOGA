// The launch ends either way (Settings → 外观 → 启动动画): 滑入, the loading tile gliding onto the start screen's
// tile, or 推进, the zoom. Either way the start screen is left with its own tile showing.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const READY = { 'moga.ask-analytics': 'off', 'moga.onboarded': '1', 'moga.seen-version': '9.9.9', 'moga.settings': ZH };

const ok = (result: unknown) => ({ body: { ok: true, result } });
const FILM = { composition: 'film', duration: 10, fps: 30, width: 1920, height: 1080, compositions: [], tracks: [], notes: [], examples: [] };
/** A MOGA that answers at once, with one project open. */
const ANSWERS = {
  'POST */api/ops/beta': ok({ unlocked: true }),
  'POST */api/ops/info': ok({ id: 'a', dir: '/a', name: 'A', compositions: [{ name: 'film', title: 'Film', duration: 10 }], assets: [], langs: [] }),
  'POST */api/ops/timeline': ok(FILM),
  'POST */api/ops/browse': ok({ folder: '', folders: [], items: [], counts: {} }),
  'POST */api/ops/list_*': ok([]),
};

for (const launch of ['glide', 'zoom'] as const)
  test(`the launch ends on the start screen (${launch})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: 'live', storage: { ...READY, 'moga.launch': launch } });
    await app.waitFor('id:launch-new', { timeout: 20000 });
    await app.waitUntil(() => !app.shows('id:splash'), { timeout: 10000 });
    const logo = app.layout('id:launch-logo')!;
    const sidebar = app.layout('id:home-sidebar')!;
    expect(logo.width).toBeGreaterThan(0);
    expect(logo.height).toBe(logo.width);
    expect(logo.x >= sidebar.x && logo.x + logo.width <= sidebar.x + sidebar.width).toBe(true);
    expect(app.viewStyle('id:launch-logo')?.opacity ?? 1).toBe(1);
  }, 60000);

// The start screen's tile takes over the moment the gliding one lands, not once its spring has come to rest about a
// second later: until then the start screen could be scrolled while the gliding tile, drawn over the window, stayed put
// over the title. On the test's clock, so a busy machine does not count: the tile lands about 0.7 s in, and its spring
// rests at about 1.5 s. (Following the page scrolled mid-flight shows in the recordings: headless views report no
// transforms.)
test('a glide hands over to the start screen the moment it lands', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    clock: {},
    network: ANSWERS,
    storage: { ...READY, 'moga.launch': 'glide' },
  });
  await app.waitFor('id:launch-new');
  expect(app.shows('id:splash')).toBe(true);
  await app.wait(1000);
  expect(app.shows('id:splash')).toBe(false);
  expect(app.viewStyle('id:launch-logo')?.opacity ?? 1).toBe(1);
}, 60000);

// The start screen has its tile laid out by the time the mark has settled, however soon that is, so a glide is not
// given up for a zoom.
for (const launch of ['glide', 'zoom'] as const)
  test(`a launch into the start screen ends as asked (${launch})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: ANSWERS, storage: { ...READY, 'moga.launch': launch } });
    expect(app.shows('id:splash')).toBe(true);
    let zoomed = false;
    await app.waitUntil(
      () => {
        zoomed ||= app.shows('id:splash-zoom');
        return !app.shows('id:splash');
      },
      { timeout: 10000 },
    );
    expect(zoomed).toBe(launch === 'zoom');
  }, 60000);

// Nobody waits for the launch to have been seen: with the project there at once, only the mark's settling and the zoom
// are left (0.5 and 0.75 s), run through on the test's clock. Held for longer, it still shows.
test('a launch whose project loads at once ends without a wait', async () => {
  const app = await open('../App.tsx', {
    platform: 'windows',
    width: 1440,
    height: 900,
    clock: {},
    storage: { 'moga.ask-analytics': 'off', 'moga.launcher': 'off', 'moga.setup': 'done' },
    network: ANSWERS,
  });
  await app.waitFor('id:tab-composition-film');
  await app.wait(500 + 750);
  expect(app.shows('id:splash')).toBe(false);
});
