// Copies on the timeline of a track composition on the web target (docs/decisions/timeline.md §5): ⌘D duplicates the
// picked clip right after itself on its track; ⌘C then ⌘V pastes it at the playhead, and where that lands on a clip it
// goes up to the track above, covering nothing; one undo each. Pictures land in out/studio-nsh/timeline-paste-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-paste.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`duplicate, copy and paste clips (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.staged({ timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'cut');
    await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
    await app.press('id:palette-row-composition:cut');
    await app.waitFor('id:tab-tsx-compositions/cut.tsx', { timeout: 5000 });
    await app.staged({ timeout: 20000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-track-number-v1', { timeout: 10000 });
    await app.waitFor('id:timeline-clip-v2/title', { timeout: 10000 });
    const x = (id: string) => app.layout(`id:timeline-clip-${id}`)!;
    // the title (0.5 to 2.5 s on track 2) picked, then ⌘D: a copy from 2.5 s on the same track
    await app.drag('id:timeline-clip-v2/title', { x: 0, y: 0 });
    await app.keyboard.press('mod+d');
    await app.waitFor('id:timeline-clip-v2/title-2', { timeout: 5000 });
    expect(Math.abs(x('v2/title-2').x - (x('v2/title').x + x('v2/title').width))).toBeLessThan(3);
    expect(Math.abs(x('v2/title-2').y - x('v2/title').y)).toBeLessThan(2);
    const whole = x('v2/title-2').width;

    // ⌘C on the title, ⌘V at the playhead (3 s): title-2 is there, so the copy goes up to track 3, title-2 untouched
    await app.drag('id:timeline-clip-v2/title', { x: 0, y: 0 });
    await app.keyboard.press('mod+c');
    await app.keyboard.press('mod+v');
    await app.waitFor('id:timeline-clip-v3/title-3', { timeout: 5000 });
    await app.wait(1000);
    expect(x('v3/title-3').y).toBeLessThan(x('v2/title-2').y - 10);
    expect(Math.abs(x('v2/title-2').width - whole)).toBeLessThan(2);
    // the picked clip's note card out of the way for the picture
    await app.keyboard.press('escape');
    await app.wait(800);
    await app.screenshot(out(`timeline-paste-${colorScheme}`));

    // two undos take both copies back
    for (let k = 0; k < 2; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1200);
    }
    expect(app.shows('id:timeline-clip-v2/title-2')).toBe(false);
    expect(app.shows('id:timeline-clip-v3/title-3')).toBe(false);
  }, 120000);
