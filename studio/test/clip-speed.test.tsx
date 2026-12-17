// A clip's speed in the tab column (features/tsx-field.tsx SpeedField, docs/decisions/media.md#speed), on the web
// target: a picked video shows its speed with the usual steps, and 2× writes set_speed, which halves the clip and
// offers the clip's sound pitch (kept or shifted, docs/decisions/media.md#speed-sound).
// Against `moga serve --project <a project whose compositions/clip.tsx holds <Group id="clip@time" duration={8}><Video id="clip"> (8 s)>` on its
// default port: nsh test --target web test/clip-speed.test.tsx. Pictures land in out/studio-nsh/clip-speed-*.png.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a clip's speed and its steps (${colorScheme})`, async () => {
    const app = await open('./clip-speed-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    await app.press('id:tsx-layer-clip@time');
    await app.press('id:tsx-layer-clip@time-properties');
    await app.waitFor('id:tsx-value-clip-speed-field');
    for (const x of [0.5, 1, 2, 3, 4, 5]) expect(app.shows(`id:tsx-value-clip-speed-speed-${x}`)).toBe(true);
    await app.wait(500);
    await app.screenshot(out(`clip-speed-${colorScheme}`));
    {
      // 2×: written by set_speed, the clip now half as long; back to 1× for the next run
      await app.press('id:tsx-value-clip-speed-speed-2');
      await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
      await app.wait(1500);
      await app.screenshot(out(`clip-speed-2x-${colorScheme}`));
      expect(app.shows('id:tsx-value-clip-pitch')).toBe(true);
      await app.press('id:tsx-value-clip-speed-speed-1');
      await app.wait(1500);
    }
  });
