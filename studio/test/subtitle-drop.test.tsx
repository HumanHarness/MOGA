// A subtitle file carried from the library and let go on the talking clip of `voice` becomes captions that follow the
// clip (add_captions with elements); the captions track's menu offers 导出字幕文件 as SRT or WebVTT and downloads the
// file; one undo takes the captions back. Pictures land in out/studio-nsh/subtitle-drop-*.png.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks --said` (media/steps.srt):
// nsh test --target web test/subtitle-drop.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a subtitle file let go on a clip becomes its captions (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    const says = (text: string) => app.texts().some((t) => t.includes(text));
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'voice');
    await app.waitFor('id:palette-row-composition:voice', { timeout: 5000 });
    await app.press('id:palette-row-composition:voice');
    await app.wait(1000);
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/talk', { timeout: 10000 });
    await app.press('id:rail-library');
    await app.wait(1500);
    await app.type('id:browse-search', 'steps');
    await app.wait(800);
    const item = 'id:card-media-media/steps.srt';
    await app.waitFor(item, { timeout: 10000 });
    await app.screenshot(out(`subtitle-drop-before-${colorScheme}`));
    const from = app.layout(item)!;
    const clip = app.layout('id:timeline-clip-v1/talk')!;
    // over the talking clip, a second in
    const to = { x: clip.x + clip.width / 6, y: clip.y + clip.height / 2 };
    await app.drag(item, { x: to.x - (from.x + from.width / 2), y: to.y - (from.y + from.height / 2) });
    await app.waitFor('id:timeline-track-number-captions', { timeout: 15000 });
    await app.waitUntil(() => says('已从字幕文件放入 3 条字幕'), { timeout: 5000 });
    await app.wait(1200);
    await app.screenshot(out(`subtitle-drop-${colorScheme}`));
    await app.rightClick('id:timeline-track-number-captions');
    await app.waitFor('id:menu-timeline-subtitles-captions', { timeout: 3000 });
    await app.hover('id:menu-timeline-subtitles-captions');
    await app.keyboard.press('arrowright');
    await app.waitFor('id:menu-timeline-subtitles-srt-captions', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`subtitle-export-menu-${colorScheme}`));
    // written out and downloaded, as any export is on the web
    await app.press('id:menu-timeline-subtitles-srt-captions');
    await app.waitUntil(() => says('voice-captions.srt'), { timeout: 10000 });
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows('id:timeline-track-number-captions'), { timeout: 5000 });
    expect(app.shows('id:timeline-clip-v1/talk')).toBe(true);
  }, 120000);
