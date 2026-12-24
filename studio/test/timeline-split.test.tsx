// B on the web target: the intro clip picked on the timeline, the playhead dragged into its middle, B splits it in two
// at the playhead (split_element): the second part shows as its own row right above, starting where the first ends,
// and one undo puts it back; Alt+] trims its tail to the playhead; Delete then takes the picked clip out and undo brings it back. Pictures land in out/studio-nsh/timeline-split-*.png.
// Against a running `moga serve` on its default port with the seeded demo (node scripts/studio-seed.ts), whose `teaser`
// is open: nsh test --target web test/timeline-split.test.tsx
import { expect, open, test } from 'nsh/test';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`B splits the picked clip at the playhead (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.keys.presets': MOGA_KEYS, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
    await app.wait(600);
    const clip = app.layout('id:timeline-clip-intro')!;
    const r = app.layout('id:timeline-ruler')!;
    const mid = clip.x + clip.width / 2;
    // the ruler takes the playhead into its middle, then a press on the clip picks it (a drag that goes nowhere)
    await app.drag('id:timeline-ruler', { x: mid - (r.x + r.width / 2) });
    await app.wait(600);
    await app.screenshot(out(`timeline-split-before-${colorScheme}`));
    await app.drag('id:timeline-clip-intro', { x: 0, y: 0 });
    await app.wait(400);
    expect(app.layout('id:timeline-clip-intro-2')).toBeNull();
    await app.keyboard.press('b');
    await app.waitFor('id:timeline-clip-intro-2', { timeout: 10000 });
    await app.wait(800);
    const a = app.layout('id:timeline-clip-intro')!;
    const b = app.layout('id:timeline-clip-intro-2')!;
    // the first ends at the playhead, the second starts there and ends where the clip did, on the row above
    expect(Math.abs(a.x - clip.x)).toBeLessThan(2);
    expect(Math.abs(a.x + a.width - b.x)).toBeLessThan(3);
    expect(Math.abs(b.x + b.width - (clip.x + clip.width))).toBeLessThan(2);
    expect(Math.abs(b.x - mid)).toBeLessThan(12);
    expect(b.y).toBeLessThan(a.y);
    // the pick let go, so the picture shows the lanes
    await app.press('id:pick-close');
    await app.wait(600);
    await app.screenshot(out(`timeline-split-after-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(app.layout('id:timeline-clip-intro-2')).toBeNull();
    expect(Math.abs(app.layout('id:timeline-clip-intro')!.width - clip.width)).toBeLessThan(2);

    // Alt+] trims the picked clip's tail to the playhead (trim_elements to); one undo puts it back
    await app.drag('id:timeline-clip-intro', { x: 0, y: 0 });
    await app.wait(400);
    await app.keyboard.press('alt+]');
    await app.wait(2000);
    const cut = app.layout('id:timeline-clip-intro')!;
    expect(Math.abs(cut.x + cut.width - mid)).toBeLessThan(12);
    expect(Math.abs(cut.x - clip.x)).toBeLessThan(2);
    await app.press('id:pick-close');
    await app.wait(400);
    await app.screenshot(out(`timeline-trim-playhead-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.wait(2000);
    expect(Math.abs(app.layout('id:timeline-clip-intro')!.width - clip.width)).toBeLessThan(2);

    // Delete takes the picked clip out (delete_elements), its row with it; one undo brings it back
    await app.drag('id:timeline-clip-intro', { x: 0, y: 0 });
    await app.wait(400);
    await app.keyboard.press('backspace');
    await app.wait(2000);
    await app.screenshot(out(`timeline-delete-after-${colorScheme}`));
    expect(app.layout('id:timeline-clip-intro')).toBeNull();
    await app.keyboard.press('mod+z');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
  }, 120000);
