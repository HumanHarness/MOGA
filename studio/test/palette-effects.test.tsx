// The effects ready to add, in the palette (studio/features/palette-effects.ts): a layer's wand opens the palette on
// its 效果 chip, typed words find a preset and Enter adds it to that layer, picked; with layers picked, the palette's
// search finds effects too and Enter adds one to each that takes it, saying in one notice which could not (a sound).
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as
// compositions/layers.tsx, a picture `photo` and a sound `music` added at its end>` on port 8793:
// nsh test --target web test/palette-effects.test.tsx. Pictures land in out/studio-nsh/palette-effects-*.png.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8793';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`add effects from the palette (${colorScheme})`, async () => {
    const app = await open('./palette-effects-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 360 }),
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');

    // the wand: the palette on the effects, all of them, for this layer
    await app.press('id:layer-effect-add-badge');
    await app.waitFor('id:palette-row-effect:glow-neon', { timeout: 5000 });
    expect(app.shows('id:palette-row-effect:grade-film')).toBe(true);
    // each card shows the effect on one sample picture, before on the left and after on the right
    await app.waitFor('id:palette-preview-effect:glow-neon', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`palette-effects-wand-${colorScheme}`));
    await app.type('id:palette-input', '霓虹');
    await app.waitUntil(() => !app.shows('id:palette-row-effect:blur'), { timeout: 3000 });
    await app.keyboard.press('enter');
    // written after Draw, before Output: the layer's rows open on it
    await app.waitFor('id:tsx-node-glow1', { timeout: 10000 });
    expect(app.texts().some((t: string) => t.includes('已给 1 个图层加上「霓虹光」'))).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`palette-effects-added-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:tsx-node-glow1'), { timeout: 5000 });

    // two picked, one a sound: the search finds the effect, Enter adds it where it can and says where it could not
    await app.keyboard.press('f8');
    await app.press('id:rail-search');
    await app.waitFor('id:palette-input', { timeout: 3000 });
    await app.type('id:palette-input', '暖色');
    await app.waitFor('id:palette-row-effect:grade-warm', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`palette-effects-search-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('1 个已添加，1 个不支持画面效果：music')), { timeout: 10000 });
    await app.wait(300);
    await app.screenshot(out(`palette-effects-skipped-${colorScheme}`));
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:tsx-node-grade1'), { timeout: 5000 });

    // a wand's kind of cards is its own: closed, the search finds every effect again (Mac mini run, 2026-12-20)
    await app.press('id:layer-effect-add-badge');
    await app.waitFor('id:palette-preview-effect:glow-neon', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
    await app.press('id:rail-search');
    await app.type('id:palette-input', '混响');
    await app.waitFor('id:palette-row-effect:sound:effect-Reverb', { timeout: 5000 });
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });

    // a press that slips a few points is no drag: the palette stays, nothing is added. Here the drag lifts before any
    // destination has answered, so this guards the outcome only; the native run on the Mac mini (2026-12-20) is where a
    // slip landed on the layer behind the card, and what CARRIED_PT in palette-effects.ts answers
    await app.press('id:rail-search');
    await app.type('id:palette-input', '金色');
    await app.waitFor('id:palette-row-effect:glow-gold', { timeout: 5000 });
    await app.drag('id:palette-row-effect:glow-gold', { x: 7, y: 3 });
    await app.wait(400);
    expect(app.shows('id:palette-row-effect:glow-gold')).toBe(true);
    expect(app.texts().some((t: string) => t.includes('加上「金色光晕」') || t.includes('没有能加效果'))).toBe(false);
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });

    // a picture effect let go on a sound's row says why nothing was added
    await app.press('id:rail-search');
    await app.type('id:palette-input', '金色');
    await app.waitFor('id:palette-row-effect:glow-gold', { timeout: 5000 });
    await app.drag('id:palette-row-effect:glow-gold', 'id:tsx-layer-music');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('不支持画面效果：music')), { timeout: 10000 });
    expect(app.shows('id:palette')).toBe(false);

    // carried out of the palette, the palette steps aside; let go over nothing it comes back as it was
    await app.press('id:rail-search');
    await app.waitFor('id:palette-input', { timeout: 3000 });
    await app.type('id:palette-input', '金色');
    await app.waitFor('id:palette-row-effect:glow-gold', { timeout: 5000 });
    await app.drag('id:palette-row-effect:glow-gold', 'id:rail-chat');
    await app.wait(400);
    expect(app.shows('id:palette-row-effect:glow-gold')).toBe(true);
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });

    // dragged onto a layer's row in the tab column, under the palette: the effect goes on that layer alone
    await app.press('id:rail-search');
    await app.waitFor('id:palette-input', { timeout: 3000 });
    await app.type('id:palette-input', '金色');
    await app.waitFor('id:palette-row-effect:glow-gold', { timeout: 5000 });
    expect(app.shows('id:palette-effect-target-photo')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`palette-effects-targets-${colorScheme}`));
    await app.drag('id:palette-row-effect:glow-gold', 'id:tsx-layer-dots');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('已给 1 个图层加上「金色光晕」')), { timeout: 10000 });
    expect(app.shows('id:palette')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`palette-effects-dropped-${colorScheme}`));
    await app.keyboard.press('mod+z');
  }, 180000);
