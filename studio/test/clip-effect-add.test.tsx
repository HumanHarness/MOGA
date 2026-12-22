// A clip that makes sound shows a quick-add on its row in the tab column (studio/features/effect-add.tsx,
// docs/decisions/media.md#sound-effects): the wand opens the palette on the sound effect cards, each playing a test
// sound as it is and with the effect (palette-sounds.ts), and the one chosen with Enter is written inside the clip in one
// edit, its row under the clip. Against `moga serve --project <a project
// whose compositions/voice.tsx holds <Audio id="voice" src="/media/voice.wav" /> and nothing else, its id the
// composition's own too>` on its default port: nsh test --target web test/clip-effect-add.test.tsx. Pictures land in
// out/studio-nsh/clip-effect-add-*.png.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`add an effect to a clip from its row (${colorScheme})`, async () => {
    const app = await open('./clip-voice-entry.tsx', {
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
    await app.keyboard.press('f2');
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.waitFor('id:effect-add-voice', { timeout: 10000 });
    await app.screenshot(out(`clip-effect-add-row-${colorScheme}`));

    await app.press('id:effect-add-voice');
    // only the sound cards: six voices and seven effects, each with its two sounds
    await app.waitFor('id:palette-sound-effect:sound:voice-robot', { timeout: 5000 });
    expect(app.shows('id:palette-preview-effect:glow-neon')).toBe(false);
    expect(app.shows('id:palette-play-original-effect:sound:effect-Reverb')).toBe(true);
    await app.press('id:palette-play-effect-effect:sound:voice-robot');
    await app.wait(600);
    await app.screenshot(out(`clip-effect-add-menu-${colorScheme}`));
    await app.press('id:palette-play-effect-effect:sound:voice-robot');
    await app.type('id:palette-input', '混响');
    await app.waitFor('id:palette-effect-target-voice', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`clip-effect-add-search-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('已给 1 个声音片段加上「混响」')), { timeout: 5000 });

    await app.waitFor('id:tsx-layer-voice-tree', { timeout: 10000 });
    await app.press('id:tsx-layer-voice-tree');
    await app.waitUntil(() => app.texts().some((t: string) => /reverb/i.test(t)), { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`clip-effect-add-done-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:tsx-layer-voice-tree'), { timeout: 5000 });
    expect(app.shows('id:effect-add-voice')).toBe(true);
  }, 120000);
