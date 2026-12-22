// 为整条轨道生成字幕 on a track's menu: the recording is transcribed first when it was not, and its captions follow by
// themselves; made again they ask first and take the place of the old ones; a failed transcription makes none.
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const running = ok({
  id: 'transcribe-1',
  kind: 'transcribe',
  input: { media: 'media:talk', src: 'media/talk.mp4' },
  status: 'running',
  done: 0,
  total: 0,
  started: '2026-12-20',
});
const written = ok({ media: 'media:talk', file: 'transcripts/talk.json', lang: 'zh', duration: 6, segments: 1, words: 8 });
const made = ok({ tracks: [{ track: 'captions', lines: 3 }], start: 0 });
const started = (transcribe: unknown) =>
  open('./captions-menu-entry.tsx', {
    platform: 'macos',
    width: 480,
    height: 500,
    locale: 'zh-CN',
    network: { [`POST ${base}transcribe`]: transcribe, [`POST ${base}add_captions`]: made } as never,
  });
type App = Awaited<ReturnType<typeof started>>;
const asked = (app: App, op: string) =>
  app
    .requests()
    .filter((r) => r.url === base + op)
    .map((r) => JSON.parse(r.body!) as Record<string, unknown>);
const choose = async (app: App, on: string, label: string) => {
  await app.rightClick(`id:${on}`);
  await app.waitUntil(() => app.menu() !== null);
  await app.chooseMenuItem(label);
};
const says = (app: App, text: string) => app.texts().some((t) => t.includes(text));

test('a track not transcribed yet is, and its captions follow when that is done', async () => {
  const app = await started(running);
  await choose(app, 'track', '为整条轨道生成字幕');
  await app.waitUntil(() => says(app, '完成后会自动生成字幕'));
  // one recording cut in two is one job
  expect(asked(app, 'transcribe')).toEqual([{ media: 'media/talk.mp4', background: true }]);
  expect(asked(app, 'add_captions')).toEqual([]);
  await app.keyboard.press('f5');
  await app.waitUntil(() => asked(app, 'add_captions').length === 1);
  expect(asked(app, 'add_captions')[0]!.from).toBe('main');
  await app.waitUntil(() => says(app, '已生成 3 条字幕'));
});

test('a transcription that fails makes no captions', async () => {
  const app = await started(running);
  await choose(app, 'track', '为整条轨道生成字幕');
  await app.waitUntil(() => says(app, '完成后会自动生成字幕'));
  await app.keyboard.press('f6');
  await app.wait(300);
  expect(asked(app, 'add_captions')).toEqual([]);
});

test('captions made again ask first, and go where the old ones are', async () => {
  const app = await started(written);
  await app.keyboard.press('f7');
  await choose(app, 'clip', '生成字幕');
  await app.waitUntil(() => says(app, '重新生成字幕？'));
  expect(asked(app, 'add_captions')).toEqual([]);
  await app.press('替换');
  await app.waitUntil(() => asked(app, 'add_captions').length === 1);
  const sent = asked(app, 'add_captions')[0]!;
  expect([sent.elements, sent.into]).toEqual([['main/a'], 'captions']);
});

test('a track with nothing heard on it has no such entry', async () => {
  const app = await started(written);
  await app.rightClick('id:pictures');
  await app.waitUntil(() => app.menu() !== null);
  expect(app.menu()!.some((m) => m.label?.includes('字幕'))).toBe(false);
});
