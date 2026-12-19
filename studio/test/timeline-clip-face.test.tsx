// A track composition's clips in the title-bar style (docs/decisions/timeline.md §7.4): a strip of its colour along
// its top with its icon and name, and under it what it shows: a video's stills, an image's picture, a text's words. On
// a small track only the strip. Pictures land in out/studio-nsh/timeline-clip-face-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `mix` it opens: nsh test --target web test/timeline-clip-face.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const TRACKS = ['v1', 'v2', 'v3', 'v4', 'v5'];

for (const colorScheme of ['light', 'dark'] as const)
  test(`a track's clips show a title strip and what they hold under it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.wait(4000);
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'mix');
    await app.waitFor('id:palette-row-composition:mix', { timeout: 5000 });
    await app.press('id:palette-row-composition:mix');
    await app.wait(1500);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v4/title', { timeout: 10000 });
    await app.wait(600);
    // at a track's own (medium) height: a strip, and under it a body tall enough for a still to read
    expect(app.shows('id:timeline-clip-head-v4/title')).toBe(true);
    expect(app.shows('id:timeline-clip-body-v4/title')).toBe(true);
    expect(app.layout('id:timeline-clip-body-v2/street')!.height).toBeGreaterThanOrEqual(24);
    // where the preview cannot draw (a machine with no GPU) its error notice covers the lowest track's header
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.scroll('id:timeline-scroll', 200);
    await app.wait(1500);
    await app.screenshot(out(`timeline-clip-face-medium-${colorScheme}`));
    await app.scroll('id:timeline-scroll', -400);

    // every track large: the text's words and the image's picture under their strips, the video's stills
    for (const t of TRACKS) {
      await app.rightClick(`id:timeline-head-row-${t}`);
      await app.waitFor(`id:menu-timeline-height-${t}`, { timeout: 5000 });
      await app.hover(`id:menu-timeline-height-${t}`);
      await app.keyboard.press('arrowright');
      await app.waitFor(`id:menu-timeline-height-large-${t}`, { timeout: 5000 });
      await app.press(`id:menu-timeline-height-large-${t}`);
      await app.wait(300);
    }
    await app.wait(4000);
    expect(app.shows('id:timeline-words-v4/title')).toBe(true);
    expect(app.shows('id:timeline-picture-v3/coffee')).toBe(true);
    expect(app.layout('id:timeline-clip-head-v2/street')!.height).toBeLessThan(20);
    expect(app.layout('id:timeline-clip-body-v2/street')!.height).toBeGreaterThan(30);
    await app.screenshot(out(`timeline-clip-face-large-${colorScheme}`));
    // the lower tracks: the video's stills
    await app.scroll('id:timeline-scroll', 200);
    await app.wait(2000);
    await app.screenshot(out(`timeline-clip-face-large-lower-${colorScheme}`));
    await app.scroll('id:timeline-scroll', -400);

    // small: the strip alone
    for (const t of TRACKS) {
      await app.rightClick(`id:timeline-head-row-${t}`);
      await app.hover(`id:menu-timeline-height-${t}`);
      await app.keyboard.press('arrowright');
      await app.waitFor(`id:menu-timeline-height-small-${t}`, { timeout: 5000 });
      await app.press(`id:menu-timeline-height-small-${t}`);
      await app.wait(300);
    }
    await app.wait(800);
    expect(app.shows('id:timeline-clip-body-v4/title')).toBe(false);
    await app.screenshot(out(`timeline-clip-face-small-${colorScheme}`));

    // back to medium, kept on this device for the next test
    for (const t of TRACKS) {
      await app.rightClick(`id:timeline-head-row-${t}`);
      await app.hover(`id:menu-timeline-height-${t}`);
      await app.keyboard.press('arrowright');
      await app.waitFor(`id:menu-timeline-height-medium-${t}`, { timeout: 5000 });
      await app.press(`id:menu-timeline-height-medium-${t}`);
      await app.wait(300);
    }
  }, 180000);
