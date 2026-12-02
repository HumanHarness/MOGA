// A sound row's play button asks the speaker to play the file itself. Headless: nsh test test/media-sound.test.tsx.
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a sound row plays its file', async () => {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    network: 'live',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:play-media-media/music.mp3', { timeout: 10000 });
  await app.press('id:play-media-media/music.mp3');
  await app.waitUntil(() => app.audio().some((c) => c.src.endsWith('music.mp3') && c.command !== 'close'), { timeout: 5000 });
}, 60000);
