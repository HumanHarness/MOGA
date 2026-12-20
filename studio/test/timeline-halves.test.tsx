// A track composition's clip halves on the web target (docs/decisions/timeline.md#halves), as Avid's Smart Tool: on by
// default under MOGA's keys (chosen here), each clip shows its upper half tinted red and its lower half amber under the pointer, with a mark of that colour at
// its end. A drag
// by shot-b's upper half 1 s earlier lands over shot-a, trimming it (move_elements overwrite); a drag by shot-a's lower
// half to shot-b's end takes it out and splices it in there, so the two trade places (insert and ripple); shot-a's tail
// dragged by its lower half 1 s earlier ripples shot-b with it (trim_elements ripple). One undo puts each back. With the
// halves off (Settings › 快捷键), a clip is one whole again. Pictures land in out/studio-nsh/timeline-halves-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-halves.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// MOGA's track keys, under which the halves are on (剪映's, the default, has none)
const STORAGE = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.keys.presets': JSON.stringify({ tracks: 'moga' }) };

type App = Awaited<ReturnType<typeof open>>;
/** Opens `cut` and its timeline. The timeline reads the project, not the preview's stage, so a machine without a GPU
 * runs this too. */
async function openCut(app: App) {
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'cut');
  await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
  await app.press('id:palette-row-composition:cut');
  await app.wait(1000);
  if (!app.shows('id:timeline-ruler')) await app.press('id:rail-timeline');
  // a track's clips are named by their path
  await app.waitFor('id:timeline-clip-v1/shot-b', { timeout: 10000 });
  await app.wait(600);
}
const near = (a: number, b: number) => Math.abs(a - b) < 3;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a clip without halves, as before (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { ...STORAGE, 'moga.timeline.halves': 'off' },
    });
    await openCut(app);
    expect(app.shows('id:timeline-clip-over-v1/shot-b')).toBe(false);
    await app.hover('id:timeline-clip-v1/shot-b');
    await app.wait(300);
    await app.screenshot(out(`timeline-halves-before-${colorScheme}`));
  }, 120000);

  test(`a clip's upper half overwrites, its lower half inserts and ripples (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage: STORAGE });
    await openCut(app);
    const a0 = app.layout('id:timeline-clip-v1/shot-a')!;
    const b0 = app.layout('id:timeline-clip-v1/shot-b')!;
    const perSecond = b0.width / 3;

    await app.hover('id:timeline-clip-over-v1/shot-b');
    await app.waitFor('id:timeline-half-mark-over-v1/shot-b', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`timeline-halves-over-${colorScheme}`));
    await app.hover('id:timeline-clip-in-v1/shot-b');
    await app.waitFor('id:timeline-half-mark-in-v1/shot-b', { timeout: 3000 });
    expect(app.shows('id:timeline-half-mark-over-v1/shot-b')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`timeline-halves-in-${colorScheme}`));

    // shot-b (3 to 6 s) by its upper half 1 s earlier: it lands over shot-a's last second, which is trimmed off
    await app.drag('id:timeline-clip-over-v1/shot-b', { x: -perSecond, y: 0 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x - perSecond), { timeout: 5000 });
    // the rows show what was covered trimmed once they have read the move back
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.width, a0.width - perSecond), { timeout: 5000 });
    await app.screenshot(out(`timeline-halves-overwrite-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x), { timeout: 5000 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.width, a0.width), { timeout: 5000 });

    // shot-a (0 to 3 s) by its lower half to shot-b's end: taken out and spliced in there, the two trade places
    await app.drag('id:timeline-clip-in-v1/shot-a', { x: 2 * b0.width, y: 0 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, a0.x), { timeout: 5000 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.x, b0.x), { timeout: 5000 });
    await app.screenshot(out(`timeline-halves-insert-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.x, a0.x), { timeout: 5000 });

    // shot-a's tail by its lower half 1 s earlier: shot-b comes back with it, no gap opens
    await app.drag('id:timeline-tail-in-v1/shot-a', { x: -perSecond, y: 0 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x - perSecond), { timeout: 5000 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.width, a0.width - perSecond), { timeout: 5000 });
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x), { timeout: 5000 });

    // Settings › 快捷键 turns them off: the clip is one whole again
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:timeline-halves', { timeout: 5000 });
    await app.scroll('id:settings', app.layout('id:timeline-halves')!.y - 300);
    await app.wait(400);
    await app.screenshot(out(`timeline-halves-settings-${colorScheme}`));
    await app.press('id:timeline-halves');
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/shot-b', { timeout: 5000 });
    expect(app.shows('id:timeline-clip-over-v1/shot-b')).toBe(false);
  }, 180000);
}
