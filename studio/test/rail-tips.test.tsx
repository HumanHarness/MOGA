// The rail's bottom group names itself where the pointer rests: Search with its keys, Settings, and the web version's
// Download with what the desktop app adds (#3137). Pictures: nsh test --target web test/rail-tips.test.tsx
import { expect, open, test } from 'nsh/test';
import { picture, THEMES } from './pictures';

for (const colorScheme of THEMES)
  test(`the rail's Search, Settings and Download show their tooltips (${colorScheme})`, async () => {
    const app = await open('./rail-tips-entry.tsx', { platform: 'macos', locale: 'en-US', width: 900, height: 760, colorScheme });
    await app.waitFor('id:rail-search');
    // in a headless browser the page's first move of the pointer only wakes it
    await app.hover('id:rail-home');
    for (const [name, says] of [
      ['search', /^Search · .*K$/],
      ['settings', /^Settings$/],
      ['download', /^Download MOGA for desktop/],
    ] as const) {
      expect(app.texts().some((t) => says.test(t) && t !== 'Settings')).toBe(false);
      await app.hover(`id:rail-${name}`);
      await app.waitFor(`id:rail-tip-${name}`, { timeout: 3000 });
      expect(app.texts().some((t) => says.test(t))).toBe(true);
      const button = app.layout(`id:rail-${name}`)!;
      expect(app.layout(`id:rail-tip-${name}`)!.x).toBeGreaterThanOrEqual(button.x + button.width);
      await app.wait(300);
      await picture(app, `../out/studio-nsh/rail-tip-${name}-${colorScheme}.png`);
    }
  }, 60000);
