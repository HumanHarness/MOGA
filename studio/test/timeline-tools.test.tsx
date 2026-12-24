// The editing tools of a track composition's timeline header (#2169, docs/decisions/timeline.md#tools) on `cut`, the
// seed's track composition: the header shows the tools and the actions, the Blade splits shot-a where it is pressed,
// the split action splits the picked clip at the playhead, and a layer composition (`teaser`) shows neither. Pictures
// of the header, wide and narrow, land in out/studio-nsh/timeline-tools-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks` (node scripts/studio-seed.ts
// --tracks): nsh test --target web test/timeline-tools.test.tsx
import { expect, open, test } from 'nsh/test';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const STORAGE = { 'moga.keys.presets': MOGA_KEYS, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' };
/** Whether shot-a is cut in two: its second part is a clip of its own. */
const cut = (app: App) => app.shows('id:timeline-clip-v1/shot-a-2');

async function openComposition(app: App, name: string, clip: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', name);
  await app.waitFor(`id:palette-row-composition:${name}`, { timeout: 5000 });
  await app.press(`id:palette-row-composition:${name}`);
  await app.wait(1000);
  if (!app.shows('id:timeline-ruler')) await app.press('id:rail-timeline');
  await app.waitFor(`id:timeline-clip-${clip}`, { timeout: 10000 });
  await app.wait(600);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the timeline's editing tools on a track composition (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage: STORAGE });
    // the timeline reads the project, not the preview's stage, so a machine without a GPU runs this too
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await openComposition(app, 'cut', 'v1/shot-a');
    // the header keeps to the common tools and edits; the rare ones have keys and menus
    for (const id of ['select', 'blade', 'ripple']) expect(app.shows(`id:timeline-tool-${id}`)).toBe(true);
    for (const id of ['slip', 'pick']) expect(app.shows(`id:timeline-tool-${id}`)).toBe(false);
    for (const id of ['split', 'ripple-delete', 'insert-gap']) expect(app.shows(`id:timeline-action-${id}`)).toBe(true);
    expect(app.shows('id:timeline-action-separate')).toBe(false);

    // a hover says what each does and its keys
    await app.hover('id:timeline-tool-blade');
    await app.waitUntil(() => app.texts().some((t) => t.includes('切换到这个工具：X')), { timeout: 3000 });
    await app.screenshot(out(`timeline-tools-hint-tool-${colorScheme}`));
    await app.hover('id:timeline-action-insert-gap');
    await app.waitUntil(() => app.texts().some((t) => t.includes('还没有，可在')), { timeout: 3000 });
    await app.screenshot(out(`timeline-tools-hint-action-${colorScheme}`));
    await app.hover('id:timeline-ruler');

    // X (MOGA's key for the Blade) turns it on; it splits shot-a where it is pressed
    await app.keyboard.press('x');
    await app.waitUntil(() => app.accessibility('id:timeline-tool-blade')?.selected === true, { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`timeline-tools-blade-${colorScheme}`));
    const clip = app.layout('id:timeline-clip-v1/shot-a')!;
    // a press in its middle, 1.5 s: the clip's left half keeps its id and ends there
    await app.drag('id:timeline-clip-v1/shot-a', { x: 0, y: 0 });
    await app.waitUntil(() => cut(app), { timeout: 10000 });
    await app.wait(400);
    expect(Math.abs((app.layout('id:timeline-clip-v1/shot-a')?.width ?? 0) - clip.width / 2) < 3).toBe(true);
    await app.screenshot(out(`timeline-tools-bladed-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !cut(app), { timeout: 10000 });
    await app.press('id:timeline-tool-select');

    // the split action splits the picked clip at the playhead
    await app.clear('id:clock');
    await app.type('id:clock', '1.5');
    await app.submit('id:clock');
    await app.wait(600);
    await app.drag('id:timeline-clip-v1/shot-a', { x: 0, y: 0 });
    await app.wait(400);
    await app.press('id:timeline-action-split');
    await app.waitUntil(() => cut(app), { timeout: 10000 });
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !cut(app), { timeout: 10000 });

    // narrow: the actions fold into More first
    await app.setViewport(1100, 1000);
    await app.wait(600);
    await app.screenshot(out(`timeline-tools-narrow-${colorScheme}`));
    await app.setViewport(1600, 1000);
    await app.wait(400);

    // a layer composition keeps its own header
    await openComposition(app, 'teaser', 'intro');
    expect(app.shows('id:timeline-tool-blade')).toBe(false);
    expect(app.shows('id:timeline-action-split')).toBe(false);
  }, 120000);
