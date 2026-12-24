// The timeline's ＋ on the web target (docs/decisions/timeline.md §7.3): with nothing picked, a new text goes at the
// playhead (4 s) on the top track, and since a clip is there, onto a new track on top, covering
// nothing; it is picked at once; one undo takes it back. (A picked clip's note card covers the timeline's header, so the
// picked track's case is the node test's: test/timeline-add.test.ts.) Pictures land in out/studio-nsh/timeline-add-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-add.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`add a text from the timeline's plus (${colorScheme})`, async () => {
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
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v2/title', { timeout: 10000 });
    await app.wait(600);
    // the playhead to 4 s, over the nested teaser on the top track
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: ruler.width / 6 });
    await app.wait(600);
    await app.press('id:timeline-add');
    await app.waitUntil(() => app.menu() !== null, { timeout: 5000 });
    await app.chooseMenuItem('文字');
    await app.waitFor('id:timeline-clip-v4/text', { timeout: 15000 });
    // the top track is taken at the playhead (the teaser from 3.5 s): it went onto a new track on top
    await app.waitFor('id:timeline-track-number-v4', { timeout: 5000 });
    const row = (id: string) => app.layout(`id:timeline-row-${id}`)!;
    expect(Math.abs(app.layout('id:timeline-clip-v4/text')!.y - row('v4').y)).toBeLessThan(3);
    // the picked clip's note card out of the way for the picture
    await app.keyboard.press('escape');
    await app.wait(800);
    await app.screenshot(out(`timeline-add-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-clip-v4/text'), { timeout: 5000 });
    await app.wait(800);
  }, 120000);
