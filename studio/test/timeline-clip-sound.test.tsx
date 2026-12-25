// A clip's own sound on the web target (docs/decisions/timeline.md §7): its right-click menu turns it off (an icon after
// its name says so) and on again; on a video it splits the sound off onto an audio clip on a new track under it, the video
// muted, one undo. Pictures land in out/studio-nsh/timeline-clip-sound-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `street` it opens: nsh test test/timeline-clip-sound.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`mute a clip and separate its audio (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': ZH },
    });
    await app.staged({ timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'street');
    await app.waitFor('id:palette-row-composition:street', { timeout: 5000 });
    await app.press('id:palette-row-composition:street');
    await app.waitFor('id:tab-tsx-compositions/street.tsx', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/street', { timeout: 10000 });
    expect(app.shows('id:timeline-clip-muted-v1/street')).toBe(false);
    await app.wait(800);

    // its own sound off, then on again
    await app.choose('id:timeline-clip-v1/street', '关闭原声');
    await app.waitFor('id:timeline-clip-muted-v1/street', { timeout: 5000 });
    await app.wait(600);
    await app.choose('id:timeline-clip-v1/street', '开启原声');
    await app.waitUntil(() => !app.shows('id:timeline-clip-muted-v1/street'), { timeout: 5000 });

    // its sound split off: an audio clip under it, as long and at the same time, the video muted
    await app.wait(600);
    await app.choose('id:timeline-clip-v1/street', '分离音频');
    await app.waitFor('id:timeline-clip-a2/street-audio', { timeout: 5000 });
    await app.waitFor('id:timeline-clip-muted-v1/street', { timeout: 5000 });
    const v = app.layout('id:timeline-clip-v1/street')!;
    const a = app.layout('id:timeline-clip-a2/street-audio')!;
    expect(Math.abs(a.x - v.x)).toBeLessThan(2);
    expect(Math.abs(a.width - v.width)).toBeLessThan(2);
    expect(a.y).toBeGreaterThan(v.y);
    await app.wait(800);
    await app.screenshot(out(`timeline-clip-sound-${colorScheme}`));

    // undo: the audio clip gone, the video's sound back; undo again: the mute and unmute before it
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-clip-a2/street-audio'), { timeout: 5000 });
    expect(app.shows('id:timeline-clip-muted-v1/street')).toBe(false);
    for (let k = 0; k < 2; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1200);
    }
  }, 120000);
