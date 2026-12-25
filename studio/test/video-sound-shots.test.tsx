// A video element's tab lists its own sound as values: Volume (keyframed like any number) and Mute. Light and dark,
// pictures in out/studio-nsh/. Against a running `moga serve` whose project has media/talk.mp4:
// nsh test --target web test/video-sound-shots.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const storage = {
  'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
  'moga.tabs': JSON.stringify({ width: 320, params: true }),
};

for (const colorScheme of THEMES)
  test(`a video's tab tunes its own sound: volume and mute (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('shift+f10');
    try {
      await app.waitFor('id:param-row-volume', { timeout: 15000 });
      await app.waitFor('id:param-row-muted', { timeout: 5000 });
      await app.wait(2500);
      await app.screenshot(`../out/studio-nsh/video-sound-${colorScheme}.png`);
      expect(true).toBe(true);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);

test('a source opens the exact placement inline and the focus button isolates it', async () => {
  const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, storage });
  await app.staged({ timeout: 30000 });
  try {
    await app.keyboard.press('shift+f2');
    await app.waitFor('id:source-use-params-video-talk', { timeout: 15000 });
    expect(app.shows('id:param-list')).toBe(false);
    await app.wait(2200);
    await app.screenshot('../out/studio-nsh/params-placements.png');
    await app.press('id:source-use-params-video-talk');
    await app.waitFor('id:element-values-talk', { timeout: 10000 });
    await app.wait(1200);
    await app.screenshot('../out/studio-nsh/params-inline-video.png');
    await app.press('id:inspect-element-talk');
    await app.waitFor('id:param-list', { timeout: 10000 });
    await app.waitFor('id:param-row-volume');
    expect(app.shows('id:source-uses')).toBe(false);
    await app.wait(1200);
    await app.screenshot('../out/studio-nsh/params-alone-video.png');
    await app.press('id:tab-handle-composition-params-video');
    await app.waitFor('id:element-values-talk', { timeout: 10000 });
    expect(app.shows('id:param-list')).toBe(false);
  } finally {
    await app.keyboard.press('f7');
    await app.wait(500);
  }
}, 90000);
