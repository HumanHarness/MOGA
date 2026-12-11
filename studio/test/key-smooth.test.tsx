// 平滑 in the curve area (key-smooth-pop.tsx), on the web target: 20 hand-keyed keyframes of an angle, none picked so
// all of them, smoothed into 3; the fit shows dashed over the curve with how far it strays before it is applied, and once
// applied the value has 3 keyframes. Pictures land in out/studio-nsh/key-smooth-*.png.
// Against a running `moga serve` (moga.server below names its address): nsh test --target web test/key-smooth.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const cases = [
  { name: 'angle', shortcut: 'f3', schemes: ['light', 'dark'] },
  { name: 'x', shortcut: 'shift+f5', schemes: ['light', 'dark'] },
] as const;
for (const { name, shortcut, schemes } of cases)
  for (const colorScheme of schemes)
    test(`${name}: 20 keyframes smoothed into 3 (${colorScheme})`, async () => {
      const app = await open('./params-entry.tsx', {
        locale: 'zh-CN',
        width: 1600,
        height: 1000,
        colorScheme,
        network: 'live',
        storage: {
          'moga.ask-analytics': 'off',
          'moga.settings': ZH,
          'moga.launcher': 'off',
          'moga.server': SERVER,
          'moga.tabs': JSON.stringify({ width: 320 }),
          'moga.params': JSON.stringify({
            mode: 'attrs',
            snap: true,
            curves: false,
          }),
        },
      });
      await app.waitFor('id:rail-chat', { timeout: 30000 });
      await app.wait(1500);
      await app.drag('id:rail-chat', { x: 0, y: 0 });
      await app.keyboard.press(shortcut);
      try {
        await app.waitFor(`id:param-row-${name}`, { timeout: 15000 });
        await app.wait(1500);
        await app.press(`id:param-filter-${name}`);
        await app.wait(500);
        await app.press('id:curve-toggle');
        await app.waitFor('id:curve-plot', { timeout: 5000 });
        await app.wait(800);
        await app.screenshot(out(`key-smooth-before-${name}-${colorScheme}`));
        expect(app.shows('id:curve-point-19')).toBe(true);

        // nothing picked: 平滑 acts on all of them
        await app.press('id:curve-smooth');
        await app.waitFor('id:curve-smooth-popup', { timeout: 3000 });
        await app.wait(800);
        await app.screenshot(out(`key-smooth-preview-${name}-${colorScheme}`));
        expect(app.texts().some((t) => t.includes('最多偏差'))).toBe(true);
        expect(app.texts()).toContain('3 / 20');

        await app.press('id:curve-smooth-apply');
        await app.wait(2000);
        await app.screenshot(out(`key-smooth-after-${name}-${colorScheme}`));
        expect(app.shows('id:curve-point-2')).toBe(true);
        expect(app.shows('id:curve-point-3')).toBe(false);
      } finally {
        await app.keyboard.press('f7');
        await app.wait(1500);
      }
    }, 180000);
