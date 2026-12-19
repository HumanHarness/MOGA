// Transcribing three files from the library in the real Studio: the file's menu, the model coming in, the
// files taking turns, and the marks once they are done. nsh test --target web test/transcribe-shots.test.tsx, against
// a running `moga serve --port 8790` on a project with media/sample-en.wav, media/interview-long.wav and
// media/street-talk.mp4, none of them transcribed.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/transcribe/${name}.png`;
const FILES = ['media-media/sample-en.wav', 'media-media/interview-long.wav', 'reference-media/street-talk.mp4'];

test('three files are transcribed from the library', async () => {
  const colorScheme = process.env.SCHEME === 'dark' ? 'dark' : 'light';
  const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));
  const app = await open('../App.tsx', {
    width: 1280,
    height: 800,
    colorScheme,
    network: 'live',
    locale: 'zh-CN',
    storage: {
      'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      'moga.launcher': 'off',
      'moga.library-view': 'list',
    },
  });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor(`id:item-${FILES[0]}`, { timeout: 10000 });
  for (const [n, f] of FILES.entries()) {
    await app.rightClick(`id:item-${f}`);
    await app.waitFor(`id:menu-transcribe-${f}`);
    await app.wait(400);
    if (!n) await shot('menu');
    await app.press(`id:menu-transcribe-${f}`);
    await app.wait(400);
  }
  const says = (text: string) => app.texts().some((t) => t.includes(text));
  await app.waitUntil(() => says('正在下载语音模型'), { timeout: 10000 });
  await app.wait(3000);
  await shot('fetching');
  await app.waitUntil(() => app.texts().some((t) => /正在转写 · \d+%/.test(t)), { timeout: 60000 });
  await shot('transcribing');
  await app.waitUntil(() => !app.shows('id:transcribe-jobs'), { timeout: 90000 });
  expect(says('3 个文件转写完成')).toBe(true);
  await app.waitUntil(() => app.texts().filter((t) => t.includes('已转写')).length === 3, { timeout: 10000 });
  await shot('done');
}, 240000);
