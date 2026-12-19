// Keys by kind of composition, and presets (#2167, docs/decisions/timeline.md §7.6): Settings › 快捷键 lists 通用,
// 轨道合成, 图层合成 and 节点图; Premiere Pro's keys on track compositions put split on Ctrl/⌘+K, a person's own key stays
// when the preset changes to DaVinci Resolve's, and 恢复为预设 clears it. Then one key does the track action on a track
// composition only: X, set for split on tracks, splits a clip of `cut` and does nothing on the layer composition
// `teaser`, where B still splits. Pictures land in out/studio-nsh/key-presets-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks): nsh test --target web test/key-presets.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The keys an action's button says it is on now (its label: 改 X 的快捷键，现在是 Ctrl+K). */
const keyOf = (app: { accessibility(s: string): { label?: string | null } | null }, id: string) =>
  /现在是 (.*)$/.exec(app.accessibility(`id:key-edit-${id}`)?.label ?? '')?.[1] ?? '';
/** Moves the playhead to `s` seconds with the clock's field. */
async function at(
  app: { clear(s: string): Promise<void>; type(s: string, t: string): Promise<void>; submit(s: string): Promise<void>; wait(ms: number): Promise<void> },
  s: string,
) {
  await app.clear('id:clock');
  await app.type('id:clock', s);
  await app.submit('id:clock');
  await app.wait(600);
}
const STORAGE = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`key presets by kind of composition in Settings (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: STORAGE });
    // the settings and the timeline read the project, not the preview's stage, so a machine without a GPU runs this too
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:keys-preset-tracks-bar', { timeout: 5000 });
    expect(app.shows('id:key-tracks-split')).toBe(true);
    expect(app.shows('id:key-layers-split')).toBe(true);
    expect(app.shows('id:key-graph-graph-cut')).toBe(true);
    // nothing chosen yet: 剪映's keys on tracks, MOGA's on layers
    expect(app.accessibility('id:keys-preset-tracks-jianying')?.selected).toBe(true);
    expect(keyOf(app, 'tracks-trim-head')).toBe('Q');
    expect(keyOf(app, 'layers-split')).toBe('B');
    await app.screenshot(out(`key-presets-default-${colorScheme}`));

    // Premiere Pro's keys on tracks: split is Ctrl/⌘+K there, and the palette's row says what the key does on tracks
    await app.press('id:keys-preset-tracks-premiere');
    await app.waitUntil(() => keyOf(app, 'tracks-split').endsWith('K'), { timeout: 3000 });
    expect(app.shows('id:key-taken-palette')).toBe(true);
    expect(keyOf(app, 'layers-split')).toBe('B');
    await app.screenshot(out(`key-presets-premiere-${colorScheme}`));

    // 剪映's own keys: Ctrl/⌘+B splits, Q trims to the playhead, A and B pick the select and blade tools
    await app.press('id:keys-preset-tracks-jianying');
    await app.waitUntil(() => keyOf(app, 'tracks-trim-head') === 'Q', { timeout: 3000 });
    expect(keyOf(app, 'tracks-split').endsWith('B')).toBe(true);
    expect(keyOf(app, 'tracks-tool-blade')).toBe('B');
    await app.screenshot(out(`key-presets-jianying-${colorScheme}`));

    // a key of one's own for snapping on tracks survives switching to DaVinci Resolve's
    await app.press('id:key-edit-tracks-time-zoom-fit');
    await app.type('id:key-input-tracks-time-zoom-fit', 'shift+f');
    await app.submit('id:key-input-tracks-time-zoom-fit');
    await app.waitFor('id:key-reset-tracks-time-zoom-fit', { timeout: 3000 });
    await app.press('id:keys-preset-tracks-resolve');
    await app.waitUntil(() => keyOf(app, 'tracks-split').endsWith('B'), { timeout: 3000 });
    expect(keyOf(app, 'tracks-snap')).toBe('N');
    expect(keyOf(app, 'tracks-time-zoom-fit').endsWith('F')).toBe(true);
    // a key already used on tracks, or everywhere, is refused
    await app.press('id:key-edit-tracks-mark-in');
    await app.type('id:key-input-tracks-mark-in', 'n');
    await app.submit('id:key-input-tracks-mark-in');
    await app.waitUntil(() => app.texts().some((t) => t.includes('已经用于')), { timeout: 3000 });
    await app.clear('id:key-input-tracks-mark-in');
    await app.submit('id:key-input-tracks-mark-in');
    // the search narrows the list
    await app.type('id:keys-search', '分割');
    await app.wait(300);
    expect(app.shows('id:key-play')).toBe(false);
    expect(app.shows('id:key-tracks-split')).toBe(true);
    await app.screenshot(out(`key-presets-search-${colorScheme}`));
    await app.clear('id:keys-search');
    await app.wait(300);
    // back to the preset's keys
    await app.press('id:keys-reset-tracks');
    await app.waitUntil(() => !app.shows('id:key-reset-tracks-time-zoom-fit'), { timeout: 3000 });
    expect(keyOf(app, 'tracks-time-zoom-fit').endsWith('Z')).toBe(true);
    await app.press('id:keys-preset-tracks-moga');
  }, 120000);

test('one key does the track action on tracks only', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    storage: { ...STORAGE, 'moga.keys': JSON.stringify({ 'tracks:split': 'x' }) },
  });
  // the settings and the timeline read the project, not the preview's stage, so a machine without a GPU runs this too
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  // cut, a track composition: X splits the picked clip
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'cut');
  await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
  await app.press('id:palette-row-composition:cut');
  await app.wait(1000);
  if (!app.shows('id:timeline-ruler')) await app.press('id:rail-timeline');
  // a track's clips are named by their path
  await app.waitFor('id:timeline-clip-v1/shot-a', { timeout: 10000 });
  await app.wait(600);
  await at(app, '1.5');
  await app.drag('id:timeline-clip-v1/shot-a', { x: 0, y: 0 });
  await app.wait(400);
  await app.keyboard.press('x');
  await app.waitUntil(() => app.texts().some((t) => t.startsWith('shot-a') && t !== 'shot-a'), { timeout: 10000 });
  await app.keyboard.press('mod+z');
  await app.wait(2000);
  expect(app.texts().filter((t) => t.startsWith('shot-a') && t !== 'shot-a')).toEqual([]);

  // teaser, a layer composition: X does nothing to the picked clip, B splits it
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'teaser');
  await app.waitFor('id:palette-row-composition:teaser', { timeout: 5000 });
  await app.press('id:palette-row-composition:teaser');
  await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
  await app.wait(600);
  await at(app, '1');
  await app.drag('id:timeline-clip-intro', { x: 0, y: 0 });
  await app.wait(400);
  await app.keyboard.press('x');
  await app.wait(1500);
  expect(app.layout('id:timeline-clip-intro-2')).toBeNull();
  await app.keyboard.press('b');
  await app.waitFor('id:timeline-clip-intro-2', { timeout: 10000 });
  await app.keyboard.press('mod+z');
  await app.wait(2000);
}, 120000);
