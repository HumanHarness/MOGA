// A sound's effects from a clip, without a mixer panel or a wire, on the web target (studio/features/sound-menu.ts,
// tsx-nodes.tsx EffectRow, docs/decisions/media.md#sound-effects): the clip's right-click menu changes its voice by
// name (变声 → 机器人) in one edit; the clip's rows then hold the effect, opened on every value it turns at its
// default, with its slider and keyframe button; undo takes it away again. Against `moga serve --project <a project
// whose compositions/voice.tsx holds <Audio id="voice" src="/media/voice.wav" /> and nothing else, its id the composition's own too>` on its default
// port: nsh test --target web test/clip-voice.test.tsx. Pictures land in out/studio-nsh/clip-voice-*.png.
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`change a clip's voice from its menu (${colorScheme})`, async () => {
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
    await app.waitFor('id:tsx-layer-voice', { timeout: 10000 });
    expect(app.shows('id:tsx-layer-voice-tree')).toBe(false);

    await app.rightClick('id:tsx-layer-voice');
    await app.waitFor('id:menu-voice-voice', { timeout: 3000 });
    // pointed at, then Right: it opens at once, without the pause a resting pointer takes
    await app.hover('id:menu-voice-voice');
    await app.keyboard.press('arrowright');
    await app.waitFor('id:menu-voice-voice-robot', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`clip-voice-menu-${colorScheme}`));
    await app.press('id:menu-voice-voice-robot');

    // the clip now holds a ring modulator, its row under the clip, every value it turns shown at its default
    await app.waitFor('id:tsx-layer-voice-tree', { timeout: 10000 });
    await app.press('id:tsx-layer-voice-tree');
    await app.waitFor('id:tsx-effect-ringModulator', { timeout: 5000 });
    await app.press('id:tsx-effect-ringModulator');
    await app.waitFor('id:tsx-value-voice/ringModulator-frequency-slider', {
      timeout: 5000,
    });
    expect(app.shows('id:tsx-value-voice/ringModulator-mix-slider')).toBe(true);
    expect(app.shows('id:tsx-value-voice/ringModulator-frequency-key')).toBe(true);
    await app.wait(800);
    await app.screenshot(out(`clip-voice-${colorScheme}`));

    // one edit, one undo
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:tsx-effect-ringModulator'), {
      timeout: 5000,
    });
    await app.wait(800);
  }, 120000);
