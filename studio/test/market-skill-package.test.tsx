// A package of a skill alone is drawn as a skill on the Marketplace, its mark and its kinds, and one of layers that
// also carries a skill stays a layer (issue #3274, features/package-kinds.ts). No Hub.
// nsh test test/market-skill-package.test.tsx
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a package of a skill alone is drawn as a skill (${colorScheme})`, async () => {
    const app = await open('./market-skill-package-entry.tsx', {
      locale: 'zh-CN',
      width: 480,
      height: 240,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
    });
    await app.waitFor('id:chips-layers', { timeout: 10000 });
    try {
      await app.screenshot(`../out/studio-nsh/skill-package-${colorScheme}.png`);
    } catch (e) {
      if (!String(e).includes('a screenshot needs a real platform')) throw e;
    }
    expect(app.shows('id:mark-skill-wand-sparkles')).toBe(true);
    expect(app.shows('id:mark-layers-layers')).toBe(true);
    // the words of each chip: what the package is, then what it holds
    expect(app.shows('label:图层')).toBe(true);
    expect(app.count('label:1 个技能')).toBe(2);
    expect(app.count('label:图层')).toBe(1);
  });
