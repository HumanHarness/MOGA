// Captions made from a track that was cut up, in the real Studio: nothing is transcribed yet, so the recording is
// written down first and the captions follow by themselves; made again, they ask first and take the old ones' place.
// nsh test --target web test/captions-shots.test.tsx, against a running `moga serve --port 8790` on a project whose
// compositions/film.tsx has a track `main` of clips cut from a recording in media/ with no transcript.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/captions/${name}.png`;

test('a cut track is captioned from its menu', async () => {
  const colorScheme = process.env.SCHEME === 'dark' ? 'dark' : 'light';
  const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));
  const app = await open('./captions-entry.tsx', {
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    locale: 'zh-CN',
    storage: {
      'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      'moga.launcher': 'off',
    },
  });
  const says = (text: string) => app.texts().some((t) => t.includes(text));
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('f6');
  await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-track-number-main', { timeout: 10000 });
  await app.keyboard.press('f7');
  await app.wait(1500);
  await app.rightClick('id:timeline-track-number-main');
  await app.waitFor('id:menu-timeline-captions-main', { timeout: 3000 });
  await app.wait(400);
  await shot('menu');
  await app.press('id:menu-timeline-captions-main');
  await app.waitUntil(() => says('完成后会自动生成字幕'), { timeout: 10000 });
  await app.waitFor('id:timeline-clip-captions/caption', { timeout: 90000 });
  expect(says('条字幕')).toBe(true);
  await app.wait(1500);
  await shot('made');
  await app.rightClick('id:timeline-track-number-main');
  await app.waitFor('id:menu-timeline-captions-main', { timeout: 3000 });
  await app.press('id:menu-timeline-captions-main');
  await app.waitUntil(() => says('重新生成字幕？'), { timeout: 5000 });
  await app.wait(400);
  await shot('again');
  await app.press('取消');
  await app.wait(600);
  await app.rightClick('id:timeline-track-number-captions');
  await app.waitFor('id:menu-timeline-precompose-captions', { timeout: 3000 });
  await app.press('id:menu-timeline-precompose-captions');
  await app.waitUntil(() => !app.shows('id:timeline-clip-captions/caption'), { timeout: 10000 });
  await app.wait(2500);
  await shot('nested');
}, 240000);
