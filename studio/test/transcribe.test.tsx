// A file's menu transcribes it, and the library says how far it has got: fetching the model, what it waits for, how
// much is written down; one that failed says why and can be gone on with.
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/api/ops/';
const post = (name: string) => 'POST ' + base + name;
const ok = (result: unknown) => ({ body: { ok: true, result } });
const job = {
  id: 'transcribe-talk.mp4',
  kind: 'transcribe',
  input: { media: 'media:talk.mp4', src: 'media/talk.mp4' },
  status: 'running',
  done: 0,
  total: 0,
  started: '2026-12-20',
};
const listing = { folder: '', folders: [], items: [], counts: {}, tags: [] };
const network = {
  [post('jobs')]: ok([]),
  [post('browse')]: ok(listing),
  [post('transcribe')]: ok(job),
  [post('cancel')]: ok({ ...job, status: 'cancelled' }),
  [post('transcript')]: ok({
    words: [
      ['Hello,', 0, 1],
      ['world.', 1, 2],
    ],
    segments: [[0, 2]],
  }),
};
const desktop = { platform: 'macos', width: 480, height: 700, locale: 'zh-CN', network } as const;
const status = 'id:transcribe-status-talk.mp4';

test("a transcription is asked for from the file's menu and followed to its end", async () => {
  const app = await open('./transcribe-entry.tsx', desktop);
  expect(app.shows('id:transcribe-jobs')).toBe(false);
  await app.rightClick('id:fresh');
  await app.waitUntil(() => app.menu() !== null);
  await app.chooseMenuItem('转写语音');
  await app.waitFor(status);
  const asked = app.requests().find((r) => r.url === base + 'transcribe');
  expect(JSON.parse(asked!.body!)).toEqual({ media: 'media/talk.mp4', background: true });
  const says = (text: string) => expect(app.texts().some((t) => t.includes(text))).toBe(true);
  await app.keyboard.press('f5');
  says('正在下载语音模型（仅需一次）· 57 MB / 229 MB');
  await app.keyboard.press('f6');
  says('等待可用内存');
  await app.keyboard.press('f7');
  says('42%');
  await app.keyboard.press('f9');
  says('转写失败：no sound in it');
  await app.press('id:transcribe-dismiss-walk.mp4');
  expect(app.shows('id:transcribe-status-walk.mp4')).toBe(false);
  await app.keyboard.press('f8');
  await app.waitUntil(() => !app.shows('id:transcribe-jobs'));
  says('talk.mp4 转写完成');
});

test('speech too quiet to be written down is said when the file is done, among others too, and never called silence', async () => {
  const network = { ...desktop.network, [post('transcript')]: ok({ words: [], segments: [], quiet: [[3, 7]] }) };
  const app = await open('./transcribe-entry.tsx', { ...desktop, network });
  const says = (text: string) => app.texts().some((t) => t.includes(text));
  await app.keyboard.press('f10');
  await app.waitUntil(() => says('talk.mp4 转写完成。有些说话声太小'));
  await app.rightClick('id:written');
  await app.waitUntil(() => app.menu() !== null);
  await app.chooseMenuItem('复制文字稿');
  await app.waitUntil(() => says('里面有人说话，但声音太小'));
  // the next one, with nothing quiet in it, is just done
  await app.keyboard.press('f11');
  await app.waitUntil(() => says('walk.mp4 转写完成'));
  expect(says('声音太小') || says('说话声太小')).toBe(false);
});

test('stopping one asks the server, and it goes', async () => {
  const app = await open('./transcribe-entry.tsx', desktop);
  await app.keyboard.press('f7');
  await app.press('id:transcribe-stop-talk.mp4');
  await app.waitUntil(() => !app.shows('id:transcribe-jobs'));
  expect(JSON.parse(app.requests().find((r) => r.url === base + 'cancel')!.body!)).toEqual({ job: job.id });
});

test('a file written down already offers its words and to do it again, and a picture offers nothing', async () => {
  const app = await open('./transcribe-entry.tsx', desktop);
  await app.rightClick('id:written');
  await app.waitUntil(() => app.menu() !== null);
  expect(app.menu()!.some((m) => m.label === '复制文字稿')).toBe(true);
  await app.chooseMenuItem('重新转写');
  await app.waitUntil(() => app.requests().some((r) => r.url === base + 'transcribe'));
  expect(JSON.parse(app.requests().find((r) => r.url === base + 'transcribe')!.body!).replace).toBe(true);
  await app.rightClick('id:picture');
  await app.waitUntil(() => app.menu() !== null);
  expect(app.menu()!.some((m) => m.label?.includes('转写'))).toBe(false);
});

test("a clip's menu transcribes the whole file it is cut from, and says where to follow it", async () => {
  const app = await open('./transcribe-entry.tsx', desktop);
  await app.rightClick('id:clip');
  await app.waitUntil(() => app.menu() !== null);
  await app.chooseMenuItem('转写语音');
  await app.waitFor(status);
  expect(JSON.parse(app.requests().find((r) => r.url === base + 'transcribe')!.body!).media).toBe('media/talk.mp4');
  await app.waitUntil(() => app.texts().some((t) => t.includes('已在素材库开始转写')));
});
