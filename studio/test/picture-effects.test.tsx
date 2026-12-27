// Picture effects on a video and an image (issue 2660, docs/decisions/nodes.md "A picture's effects"): the wand on the
// image's row and a card dropped on the video's add one each, a video keeps its sound effect beside it, their graph runs
// from the layer itself to Output, their effects are saved as a preset, and undo leaves both as they were first written.
// With `--target web`, pictures land in out/studio-nsh/picture-effects-*.png.
import { expect, test } from 'nsh/test';
import { quiet } from './place';
import { open, THEMES, type Studio } from './studio';

const written = (app: Studio, op: string) =>
  app
    .requests()
    .filter((r) => r.url.endsWith('/api/ops/' + op))
    .map((r) => JSON.parse(r.body!) as Record<string, unknown>);

for (const colorScheme of THEMES)
  test(`a video and an image take picture effects (${colorScheme})`, async () => {
    const app = await open('./picture-effects-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.tabs': JSON.stringify({ width: 380 }) },
    });
    const shot = async (name: string) => {
      await quiet(app);
      await app.wait(600);
      await app.screenshot(`../out/studio-nsh/picture-effects-${name}-${colorScheme}.png`);
    };
    await app.waitFor('id:rail-timeline', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-layer-coffee', { timeout: 20000 });
    await app.staged();
    await quiet(app);
    await shot('before');

    // the image, from its row's wand: every layer that draws can take it, the sound cannot
    await app.press('id:layer-effect-add-coffee');
    await app.type('id:palette-input', '金色');
    await app.waitFor('id:palette-row-effect:glow-gold', { timeout: 5000 });
    await shot('palette');
    await app.keyboard.press('enter');
    await app.waitFor('id:tsx-node-glow1', { timeout: 10000 });
    expect(app.shows('id:tsx-node-coffee-out')).toBe(true);

    // the video, by a card let go on its row, then a sound effect from its other button
    await app.press('id:rail-search');
    await app.type('id:palette-input', '暖色');
    await app.waitFor('id:palette-row-effect:grade-warm', { timeout: 5000 });
    await app.drag('id:palette-row-effect:grade-warm', 'id:tsx-layer-street');
    await app.waitFor('id:tsx-node-grade1', { timeout: 10000 });
    await app.press('id:effect-add-street');
    await app.type('id:palette-input', '混响');
    await app.waitFor('id:palette-row-effect:sound:effect-Reverb', { timeout: 5000 });
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.texts().some((t) => t.includes('已给 1 个声音片段加上「混响」')), { timeout: 10000 });
    await quiet(app);
    expect(app.shows('id:tsx-node-grade1')).toBe(true);
    await shot('after');

    // its effects are all a picture has to give, so the dialog asks only a name
    await app.choose('id:tsx-layer-coffee', '存成预设…');
    await app.waitFor('id:preset-dialog', { timeout: 5000 });
    expect(app.shows('id:preset-takes-effects')).toBe(false);
    await app.clear('id:preset-name');
    await app.type('id:preset-name', 'gold');
    await shot('save');
    await app.press('id:preset-done');
    await app.waitUntil(() => !app.shows('id:preset-dialog'), { timeout: 10000 });
    expect(written(app, 'save_preset').at(-1)).toMatchObject({ layer: 'coffee', name: 'gold', effects: true });

    await app.press('id:tsx-layer-street');
    await app.press('id:rail-graph');
    for (const box of ['street', 'grade1', 'street-out']) await app.waitFor(`id:graph-box-${box}`, { timeout: 10000 });
    await shot('graph');
    expect(app.shows('id:graph-box-reverb')).toBe(false);

    await app.press('id:tsx-layer-music');
    for (let i = 0; i < 3; i++) {
      await app.keyboard.press('mod+z');
      await quiet(app);
    }
    await app.waitUntil(() => !app.shows('id:tsx-node-glow1') && !app.shows('id:tsx-node-coffee-out') && !app.shows('id:tsx-node-grade1'), { timeout: 10000 });
  }, 180000);
