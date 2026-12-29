// 为整条轨道生成字幕 on a track's menu: the recording is transcribed first when it was not, and its captions follow by
// themselves, also after a retry; made again they ask first and take the place of the old ones; a failed transcription makes none. A
// subtitle file let go on a clip follows its cut, let go elsewhere starts at the drop, and says what of its look stayed
// behind; a captions track's menu writes it out as SRT or VTT.
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const job = {
  id: 'transcribe-1',
  kind: 'transcribe',
  input: { media: 'media:talk', src: 'media/talk.mp4' },
  status: 'running',
  done: 0,
  total: 0,
  started: '2026-12-20',
};
const running = ok(job);
const written = ok({ media: 'media:talk', file: 'transcripts/talk.json', lang: 'zh', duration: 6, segments: 1, words: 8 });
const made = ok({ tracks: [{ track: 'captions', lines: 3 }], start: 0 });
const exported = ok({ out: 'out/film-captions.srt', lines: 3, skipped: 1 });
const started = (transcribe: unknown, captions = made) =>
  open('./captions-menu-entry.tsx', {
    platform: 'macos',
    width: 480,
    height: 500,
    locale: 'zh-CN',
    network: {
      [`POST ${base}transcribe`]: transcribe,
      [`POST ${base}add_captions`]: (r: { body?: string }) =>
        JSON.parse(r.body ?? '{}').subtitles?.endsWith('.ass')
          ? ok({ tracks: [{ track: 'captions', lines: 2 }], format: 'ass', left_out: ['styles'] })
          : captions,
      [`POST ${base}export_captions`]: exported,
    } as never,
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

test('captions made where someone speaks too quietly say words may be missing', async () => {
  const quiet = ok({ tracks: [{ track: 'captions', lines: 3 }], start: 0, too_quiet: ['media/talk.mp4'] });
  const app = await started(written, quiet);
  await choose(app, 'track', '为整条轨道生成字幕');
  await app.waitUntil(() => says(app, '已生成 3 条字幕。有些说话声太小'));
});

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

/** Asks for the track's captions, and its transcription fails; every job asked for is a new one. */
const failed = async () => {
  let n = 0;
  const app = await started(() => ok({ ...job, id: `transcribe-${++n}`, started: `2026-12-2${n}` }));
  await choose(app, 'track', '为整条轨道生成字幕');
  await app.waitUntil(() => says(app, '完成后会自动生成字幕'));
  await app.keyboard.press('f6');
  await app.waitFor('id:transcribe-retry-talk.mp4');
  return app;
};
const retry = async (app: App) => {
  await app.press('id:transcribe-retry-talk.mp4');
  await app.waitFor('id:transcribe-stop-talk.mp4');
};

test('a transcription that failed and is done on its retry makes the captions, once', async () => {
  const app = await failed();
  await retry(app);
  // it can fail more than once
  await app.keyboard.press('f6');
  await app.waitFor('id:transcribe-retry-talk.mp4');
  await retry(app);
  expect(asked(app, 'add_captions')).toEqual([]);
  await app.keyboard.press('f5');
  await app.waitUntil(() => says(app, '已生成 3 条字幕'));
  expect(asked(app, 'add_captions').map((a) => a.from)).toEqual(['main']);
});

test('captions asked for again after a failure are made once', async () => {
  const app = await failed();
  await choose(app, 'track', '为整条轨道生成字幕');
  await app.waitFor('id:transcribe-stop-talk.mp4');
  await app.keyboard.press('f5');
  await app.waitUntil(() => says(app, '已生成 3 条字幕'));
  await app.wait(300);
  expect(asked(app, 'add_captions').length).toBe(1);
});

test('once a failure is put away, transcribing the recording later makes no captions', async () => {
  const app = await failed();
  await app.press('id:transcribe-dismiss-talk.mp4');
  await app.waitUntil(() => !app.shows('id:transcribe-jobs'));
  // the same recording is transcribed anew, by an agent or from its own menu
  await app.keyboard.press('f10');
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

test('a subtitle file let go on a clip follows its cut; let go past the clips it starts where it was let go', async () => {
  const app = await started(written);
  await app.keyboard.press('f7');
  await app.keyboard.press('f8');
  await app.waitUntil(() => says(app, '已从字幕文件放入 3 条字幕'));
  expect(asked(app, 'add_captions')[0]).toEqual({ composition: 'compositions/film.tsx', subtitles: 'media/talk.srt', elements: ['main/a'] });
  await app.keyboard.press('f9');
  await app.waitUntil(() => asked(app, 'add_captions').length === 2);
  expect(asked(app, 'add_captions')[1]).toEqual({ composition: 'compositions/film.tsx', subtitles: 'media/talk.ass', at: 5 });
  // an ASS file's look is said to stay behind, never shown as brought in
  await app.waitUntil(() => says(app, '文件自带的字体、颜色、位置和粗体、斜体没有带进来'));
});

test('a captions track is written out as SRT, and what was left out is said', async () => {
  const app = await started(written);
  await app.rightClick('id:captions');
  await app.waitUntil(() => app.menu() !== null);
  await app.chooseMenuItem('导出字幕文件 > SRT（多数视频网站）');
  await app.waitUntil(() => asked(app, 'export_captions').length === 1);
  expect(asked(app, 'export_captions')[0]).toEqual({ composition: 'compositions/film.tsx', track: 'captions', format: 'srt' });
  await app.waitUntil(() => says(app, 'out/film-captions.srt'));
  await app.waitUntil(() => says(app, '有 1 条字幕的文字是关键帧或表达式'));
  // a track of no texts has no such entry
  await app.keyboard.press('escape');
  await app.rightClick('id:track');
  await app.waitUntil(() => app.menu() !== null);
  expect(app.menu()!.some((m) => m.label?.startsWith('导出字幕文件'))).toBe(false);
});
