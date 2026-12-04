// The palette (Ctrl/⌘+K) is pressed all the time, so it and its backdrop show and go at once, with no slide or fade.
// A step resolves only once no native animation runs, so a step that opens or closes it in less than half the dialog's
// slide (320 ms) ran none: headless, the slide takes ~340 ms and no animation ~5 ms. Headless on purpose (the web
// target's steps take ~200 ms of the browser's own), against a running `moga serve` (node scripts/studio-seed.ts):
//   cd studio && nsh test test/palette-motion.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const SLIDE_MS = 320;

async function timed(app: App, keys: string) {
  const start = Date.now();
  await app.keyboard.press(keys);
  return Date.now() - start;
}

test('the palette and its backdrop show and go on the first frame', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      'moga.launcher': 'off',
    },
  });
  await app.waitFor('id:composer', { timeout: 20000 });
  // the first opening also loads the palette's code and asks for the library: open and close once before timing
  await app.keyboard.press('mod+k');
  await app.waitFor('id:palette-kind-composition', { timeout: 5000 });
  await app.keyboard.press('escape');

  for (let i = 0; i < 3; i++) {
    expect(await timed(app, 'mod+k')).toBeLessThan(SLIDE_MS / 2);
    // whole at once: the field and the backdrop on screen and fully opaque
    expect(app.shows('id:palette-input')).toBe(true);
    expect(app.viewStyle('id:palette-input')?.effectiveOpacity).toBe(1);
    expect(app.viewStyle('id:palette-backdrop')?.effectiveOpacity).toBe(1);

    expect(await timed(app, 'escape')).toBeLessThan(SLIDE_MS / 2);
    expect(app.shows('id:palette')).toBe(false);
    expect(app.shows('id:palette-backdrop')).toBe(false);
  }
}, 120000);
