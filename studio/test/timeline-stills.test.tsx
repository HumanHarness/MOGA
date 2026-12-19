// A video clip's stills on the timeline (#2164, docs/decisions/timeline.md#stills), on the web target: the clip opens as
// its flat colour, then its stills come along it, each a time of its file's ladder; zoomed in, the stills made before
// are shown again before any new one comes. Pictures land in out/studio-nsh/timeline-stills-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `street` it opens: nsh test --target web test/timeline-stills.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a video clip shows its stills, and zooming in keeps them (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    // the timeline needs no stage: its preview may still be loading
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'street');
    await app.waitFor('id:palette-row-composition:street', { timeout: 5000 });
    await app.press('id:palette-row-composition:street');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-stills-v1/street', { timeout: 15000 });
    // its stills come, each inside the clip's bar
    const still = 'id:timeline-still-v1/street';
    await app.waitUntil(() => app.count(still) >= 3, { timeout: 30000 });
    await app.wait(800);
    const bar = app.layout('id:timeline-clip-v1/street')!;
    const n = app.count(still);
    for (let i = 0; i < n; i++) {
      const box = app.layout(`${still} >> nth=${i}`)!;
      expect(box.y).toBeGreaterThanOrEqual(bar.y - 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y + bar.height + 0.5);
      expect(box.x).toBeGreaterThanOrEqual(bar.x - 0.5);
    }
    await app.screenshot(out(`timeline-stills-${colorScheme}`));
    // zoomed in, the slots that ask for times made before show them at once, before any new still is made
    await app.press('id:timeline-zoom-in');
    await app.wait(150);
    expect(app.count(still)).toBeGreaterThan(0);
    await app.waitUntil(() => app.count(still) >= n, { timeout: 30000 });
    await app.wait(600);
    await app.screenshot(out(`timeline-stills-zoomed-${colorScheme}`));
  }, 120000);
