// A track composition's clip halves on the web target (docs/decisions/timeline.md#halves), as Avid's Smart Tool: on by
// default under MOGA's and 剪映's keys, each clip shows its upper half tinted red and its lower half amber under the pointer, with a mark of that colour
// at its end. A drag by shot-b's upper half 1 s earlier lands over shot-a, trimming it (move_elements overwrite); a drag by shot-b's lower
// half 1 s later is a plain move (#2461): it lands there and its gap stays, shot-a untouched; shot-a's tail
// dragged by its lower half 1 s earlier ripples shot-b with it (trim_elements ripple). One undo puts each back. With the
// halves off (Settings › 快捷键), a clip is one whole again. Pictures land in out/studio-nsh/timeline-halves-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks), whose `cut` it opens: nsh test --target web test/timeline-halves.test.tsx
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const STORAGE = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' };

const near = (a: number, b: number) => Math.abs(a - b) < 3;

for (const [tracks, enabled] of [
  ['moga', true],
  ['jianying', true],
  ['premiere', false],
  ['resolve', false],
  ['finalcut', false],
] as const)
  test(`clip halves default to ${enabled ? 'on' : 'off'} with ${tracks} keys`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      network: 'live',
      storage: { ...STORAGE, 'moga.keys.presets': JSON.stringify({ tracks }) },
    });
    await openTimeline(app, 'cut');
    expect(app.shows('id:timeline-clip-over-v1/shot-b')).toBe(enabled);
    expect(app.shows('id:timeline-clip-in-v1/shot-b')).toBe(enabled);
  }, 60000);

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a saved choice turns halves off without a preset (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { ...STORAGE, 'moga.timeline.halves': 'off' },
    });
    await openTimeline(app, 'cut');
    expect(app.shows('id:timeline-clip-over-v1/shot-b')).toBe(false);
    await app.hover('id:timeline-clip-v1/shot-b');
    await app.wait(300);
    await app.screenshot(out(`timeline-halves-before-${colorScheme}`));
  }, 120000);

  test(`without a preset, a clip's upper half overwrites, its lower half moves it plainly (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage: STORAGE });
    await openTimeline(app, 'cut');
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
    // Once the neighbour reflects the write, the moved clip must no longer carry the drag offset a second time.
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.width, a0.width - perSecond), { timeout: 5000 });
    expect(near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x - perSecond)).toBe(true);
    await app.screenshot(out(`timeline-halves-overwrite-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x), { timeout: 5000 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-a')!.width, a0.width), { timeout: 5000 });

    // shot-b (3 to 6 s) by its lower half 1 s later: a plain move (#2461), it lands at 4 s, the second it left stays empty
    // and shot-a is untouched (before, it was taken out and spliced in, closing the gap behind it)
    await app.drag('id:timeline-clip-in-v1/shot-b', { x: perSecond, y: 0 });
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x + perSecond), { timeout: 5000 });
    expect(near(app.layout('id:timeline-clip-v1/shot-a')!.width, a0.width)).toBe(true);
    await app.screenshot(out(`timeline-halves-move-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => near(app.layout('id:timeline-clip-v1/shot-b')!.x, b0.x), { timeout: 5000 });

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
