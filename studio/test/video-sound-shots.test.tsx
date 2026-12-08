// A video element's tab lists its own sound as values: Volume (keyframed like any number) and Mute. Light and dark,
// pictures in out/studio-nsh/. Against a running `moga serve` whose project has media/talk.mp4:
// nsh test --target web test/video-sound-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const storage = {
  'moga.server': SERVER,
  'moga.ask-analytics': 'off',
  'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
  'moga.launcher': 'off',
  'moga.tabs': JSON.stringify({ width: 320, params: true }),
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`a video's tab tunes its own sound: volume and mute (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, network: 'live', storage });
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
