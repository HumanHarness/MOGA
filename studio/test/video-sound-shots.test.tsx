// A video element's tab lists its own sound as values: Volume (keyframed like any number); its mute is the switch
// of its row on the timeline. Light and dark,
// pictures in out/studio-nsh/. Against a running `moga serve` whose project has media/talk.mp4:
// nsh test --target web test/video-sound-shots.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const storage = {
  'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
  'moga.tabs': JSON.stringify({ width: 320, params: true }),
};

for (const colorScheme of THEMES)
  test(`a video's tab tunes its own sound: volume (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, colorScheme, storage });
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('shift+f10');
    try {
      await app.waitFor('id:tsx-value-talk-volume', { timeout: 15000 });
      await app.wait(2500);
      await app.screenshot(`../out/studio-nsh/video-sound-${colorScheme}.png`);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);

test('a source lists where it is placed, and a press there opens the film with the element picked', async () => {
  const app = await open('./params-entry.tsx', { locale: 'zh-CN', width: 1600, height: 1000, storage });
  await app.staged({ timeout: 30000 });
  try {
    await app.keyboard.press('shift+f2');
    const use = 'id:source-use-compositions/params-video.tsx-talk';
    await app.waitFor(use, { timeout: 15000 });
    await app.press(use);
    await app.waitUntil(() => app.accessibility('id:tsx-layer-talk')?.selected === true, { timeout: 15000 });
    expect(app.shows(use)).toBe(false);
  } finally {
    await app.keyboard.press('f7');
    await app.wait(500);
  }
}, 90000);
