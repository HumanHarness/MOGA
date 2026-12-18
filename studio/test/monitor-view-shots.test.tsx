// The preview's monitor view and the project's delivery view (#2006, docs/decisions/colour.md#views), light and dark:
// the header chip says the view this computer's preview shows, its panel chooses one or bypasses it, and the project
// settings' 交付视图 chooses what exports are written through. Against `moga serve --port 8790 --project <a copy of
// examples/tobs>` after `moga set_project_colour engine/fixture/ocio/mini-v1 --working ACEScg`, `moga
// set_delivery_view --display sRGB --view Film` and `moga set_monitor_view --display sRGB --view "Film (trilinear)"`
// there: nsh test --target web test/monitor-view-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const SHOTS = process.env.MOGA_SHOTS ?? '../out/studio-nsh';
const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`monitor and delivery views ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
    });
    const shot = (name: string) => app.screenshot(`${SHOTS}/monitor-view-${name}-${colorScheme}.png`);
    await app.waitFor('id:stage-frame', { timeout: 30000 });
    await app.waitFor('id:preview-view', { timeout: 20000 });
    expect(app.shows('text:sRGB · Film (trilinear)')).toBe(true);
    await shot('chip');
    await app.press('id:preview-view');
    await app.waitFor('text:经过视图', { timeout: 10000 });
    await app.wait(400);
    await shot('panel');
    // bypass: the chip says so, filled; then back to the view
    await app.press('text:旁路');
    await app.waitFor('id:preview-view-now', { timeout: 10000 });
    await app.wait(600);
    expect(app.shows('text:sRGB · Film (trilinear)')).toBe(true);
    await shot('bypass');
    await app.press('text:经过视图');
    await app.wait(400);
    await app.keyboard.press('Escape');
    await app.wait(300);
    // the project's delivery view, in the project settings
    if (!app.shows('id:project-menu')) await app.press('id:rail-library');
    await app.waitFor('id:project-menu', { timeout: 15000 });
    await app.press('id:project-menu');
    await app.press('label:工程设置…');
    await app.waitFor('id:project-colour-delivery', { timeout: 10000 });
    await app.wait(800);
    await shot('delivery');
    await app.press('id:project-colour-delivery');
    await app.wait(500);
    await shot('delivery-pick');
  }, 120000);
