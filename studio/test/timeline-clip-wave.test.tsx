// A clip's waveform on the web target (docs/decisions/timeline.md#clips, #2165): a video's own sound along its foot and
// a sound across its clip, worked out on the server the first time they are drawn; a muted clip's waveform is faded.
// Pictures land in out/studio-nsh/timeline-clip-wave-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `voice` it opens: nsh test --target web test/timeline-clip-wave.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a video's and a sound's waveform (${colorScheme})`, async () => {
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
    await app.type('id:palette-input', 'voice');
    await app.waitFor('id:palette-row-composition:voice', { timeout: 5000 });
    await app.press('id:palette-row-composition:voice');
    await app.waitFor('id:tab-composition-voice', { timeout: 5000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/talk', { timeout: 10000 });
    // flat colour while the peaks are worked out, then the waveform: the video's along its foot, the music's across it
    await app.waitFor('id:timeline-wave-v1/talk', { timeout: 30000 });
    await app.waitFor('id:timeline-wave-a1/music', { timeout: 30000 });
    const clip = app.layout('id:timeline-clip-v1/talk')!;
    const wave = app.layout('id:timeline-wave-v1/talk')!;
    expect(Math.abs(wave.x - clip.x)).toBeLessThan(2);
    expect(Math.abs(wave.width - clip.width)).toBeLessThan(2);
    await app.wait(800);
    await app.screenshot(out(`timeline-clip-wave-${colorScheme}`));

    // its own sound off: its waveform stays, faded
    await app.rightClick('id:timeline-clip-v1/talk');
    await app.waitFor('id:menu-clip-mute-v1/talk', { timeout: 3000 });
    await app.wait(400);
    await app.press('id:menu-clip-mute-v1/talk');
    await app.waitFor('id:timeline-clip-muted-v1/talk', { timeout: 5000 });
    expect(app.shows('id:timeline-wave-v1/talk')).toBe(true);
    await app.wait(800);
    await app.screenshot(out(`timeline-clip-wave-muted-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-clip-muted-v1/talk'), { timeout: 5000 });
  }, 120000);
