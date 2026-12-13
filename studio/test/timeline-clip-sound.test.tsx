// A clip's own sound on the web target (docs/decisions/timeline.md §7): its right-click menu turns it off (an icon after
// its name says so) and on again; on a video it splits the sound off onto an audio clip on a new track under it, the video
// muted, one undo. Pictures land in out/studio-nsh/timeline-clip-sound-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `street` it opens: nsh test --target web test/timeline-clip-sound.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`mute a clip and separate its audio (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'street');
    await app.waitFor('id:palette-row-composition:street', { timeout: 5000 });
    await app.press('id:palette-row-composition:street');
    await app.waitFor('id:tab-composition-street', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-street', { timeout: 10000 });
    expect(app.shows('id:timeline-clip-muted-street')).toBe(false);
    await app.wait(800);

    // its own sound off, then on again
    await app.rightClick('id:timeline-clip-street');
    await app.press('id:menu-clip-mute-street');
    await app.waitFor('id:timeline-clip-muted-street', { timeout: 5000 });
    await app.wait(600);
    await app.rightClick('id:timeline-clip-street');
    await app.press('id:menu-clip-unmute-street');
    await app.waitUntil(() => !app.shows('id:timeline-clip-muted-street'), { timeout: 5000 });

    // its sound split off: an audio clip under it, as long and at the same time, the video muted
    await app.wait(600);
    await app.rightClick('id:timeline-clip-street');
    await app.waitFor('id:menu-clip-separate-street', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`timeline-clip-sound-menu-${colorScheme}`));
    await app.press('id:menu-clip-separate-street');
    await app.waitFor('id:timeline-clip-street-audio', { timeout: 5000 });
    await app.waitFor('id:timeline-clip-muted-street', { timeout: 5000 });
    const v = app.layout('id:timeline-clip-street')!;
    const a = app.layout('id:timeline-clip-street-audio')!;
    expect(Math.abs(a.x - v.x)).toBeLessThan(2);
    expect(Math.abs(a.width - v.width)).toBeLessThan(2);
    expect(a.y).toBeGreaterThan(v.y);
    await app.wait(800);
    await app.screenshot(out(`timeline-clip-sound-${colorScheme}`));

    // undo: the audio clip gone, the video's sound back; undo again: the mute and unmute before it
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-clip-street-audio'), { timeout: 5000 });
    expect(app.shows('id:timeline-clip-muted-street')).toBe(false);
    for (let k = 0; k < 2; k++) {
      await app.keyboard.press('mod+z');
      await app.wait(1200);
    }
  }, 120000);
