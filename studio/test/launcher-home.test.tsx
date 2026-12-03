// The start screen once it is set up: MOGA and the ways in on the left, the projects to go back to on the right, both in
// the middle of the window; MOGA Hub's public projects below, on scrolling. Wide, narrow, light and dark.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  for (const [width, height] of [
    [1440, 900],
    [820, 900],
  ] as const)
    test(`start screen home ${width} (${colorScheme})`, async () => {
      const app = await open('../App.tsx', { locale: 'zh-CN', width, height, colorScheme, network: 'live', storage: READY });
      await app.waitFor('id:launch-sample', { timeout: 20000 });
      for (const id of ['sample', 'new', 'open', 'pack']) expect(app.shows(`id:launch-${id}`)).toBe(true);
      await app.wait(3000); // the launch's zoom, the projects and the Hub's answers
      await app.screenshot(out(`home-${width}-${colorScheme}`));
      await app.scroll('id:launcher-scroll', 2000);
      await app.wait(800);
      await app.screenshot(out(`home-${width}-scrolled-${colorScheme}`));
    }, 60000);
