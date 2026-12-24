// The palette finds moments by what is said in them (#2436): a caption on a timeline, a line of a transcribed video and a
// line of a subtitle file are cards of their own, with the frame on screen then; the highlighted one shows the lines
// around it and, for a transcript's line, the compositions that play it. Against `moga serve` on the demo project
// seeded with node scripts/studio-seed.ts --tracks --subtitles --said; pictures in out/studio-nsh/.
import { expect, open, test } from 'nsh/test';

const storage = {
  'moga.ask-analytics': 'off',
  'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
  'moga.launcher': 'off',
};
const options = { locale: 'zh-CN', width: 1440, height: 900, network: 'live' as const };
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const CAPTION = 'said:composition:subs/sub2@2.5-4.5';
const LINE = 'said:media:talk@2.0-4.0';
const SUBTITLE = 'said:media:steps@2.0-3.5';

for (const colorScheme of ['light', 'dark'] as const)
  test(`the palette finds what is said, with its frame and where it is heard (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { ...options, colorScheme, storage });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.keyboard.press('mod+k');
    await app.waitFor('id:palette-grid', { timeout: 3000 });
    // only what is said
    await app.press('id:palette-kind-said');
    // a caption on the timeline: its composition's frame then
    await app.type('id:palette-input', '第二句');
    await app.waitFor(`id:palette-row-${CAPTION}`, { timeout: 10000 });
    await app.waitFor(`id:palette-picture-${CAPTION}`, { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`palette-said-caption-${colorScheme}`));
    // a transcribed video's line: the video's frame, the lines around it, and the composition whose clip plays it
    await app.clear('id:palette-input');
    await app.type('id:palette-input', '九十二');
    await app.waitFor(`id:palette-row-${LINE}`, { timeout: 10000 });
    await app.waitFor(`id:palette-picture-${LINE}`, { timeout: 30000 });
    await app.waitFor('id:palette-said-heard-voice-talk', { timeout: 10000 });
    expect(app.shows('id:palette-said-before')).toBe(true);
    expect(app.shows('id:palette-said-after')).toBe(true);
    await app.wait(800);
    await app.screenshot(out(`palette-said-transcript-${colorScheme}`));
    // a subtitle file's line: no frame and nowhere to open; it says how it gets onto a timeline
    await app.clear('id:palette-input');
    await app.type('id:palette-input', '磨粉');
    await app.waitFor(`id:palette-row-${SUBTITLE}`, { timeout: 10000 });
    await app.waitFor('id:palette-said-subtitle', { timeout: 5000 });
    await app.screenshot(out(`palette-said-subtitle-${colorScheme}`));
    // the list: the same frames at the end of each row
    await app.clear('id:palette-input');
    await app.type('id:palette-input', '第');
    await app.press('id:palette-view-list');
    await app.waitFor(`id:palette-picture-${CAPTION}`, { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`palette-said-list-${colorScheme}`));
    await app.press('id:palette-view-grid');
    // Enter on a caption opens its composition at that moment
    await app.clear('id:palette-input');
    await app.type('id:palette-input', '第二句');
    await app.waitFor(`id:palette-row-${CAPTION}`, { timeout: 10000 });
    await app.keyboard.press('enter');
    await app.waitFor('id:tab-composition-subs', { timeout: 10000 });
    expect(app.shows('id:palette')).toBe(false);
    await app.wait(1500);
    await app.screenshot(out(`palette-said-opened-${colorScheme}`));
    // where a transcript's line is heard opens that composition there
    await app.press('id:rail-search');
    await app.waitFor('id:palette-grid', { timeout: 3000 });
    await app.press('id:palette-kind-said');
    await app.type('id:palette-input', '九十二');
    await app.waitFor('id:palette-said-heard-voice-talk', { timeout: 10000 });
    await app.press('id:palette-said-heard-voice-talk');
    await app.waitFor('id:tab-composition-voice', { timeout: 10000 });
    // the palette leaves, so the composition opened is in sight
    await app.wait(1500);
    expect(app.shows('id:palette')).toBe(false);
  }, 180000);
