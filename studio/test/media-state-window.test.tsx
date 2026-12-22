import { expect, open, test } from 'nsh/test';

const base = (id: string) => 'http://127.0.0.1:8790/p/' + id + '/api/ops/';
const path = 'media/picture.webp';
const file = { path, phase: 'coming', preview: 'waits', kind: 'image', size: 100 };
const ok = (result: unknown, delay = 0) => ({ body: { ok: true, result }, delay });

test('two windows downloading the same path show their own progress and read their own failure', async () => {
  const network = Object.fromEntries(
    ['editor', 'other'].flatMap((id, i) => [
      ['POST ' + base(id) + 'fetch_media', { delay: 1600, body: { ok: false, error: id + '-failed', ref: 'E-1234' } }],
      [
        'POST ' + base(id) + 'downloads',
        ok([{ url: 'later:' + path, id, label: path, received: (i + 1) * 10, total: 100, status: 'downloading', attempt: 1 }]),
      ],
      ['POST ' + base(id) + 'media_state', ok([{ ...file, phase: 'failed', preview: 'none', error: id + '-failed' }])],
    ]),
  );
  const app = await open('./media-state-entry.tsx', { platform: 'macos', network });
  await app.keyboard.press('f5');
  await app.waitFor('text:editor/job/10');
  await app.waitFor('text:other/job/20');
  await app.waitFor('text:editor/file/editor-failed');
  await app.waitFor('text:other/file/other-failed');
  for (const id of ['editor', 'other']) {
    expect(
      app
        .requests()
        .filter((r) => r.url === base(id) + 'media_state')
        .map((r) => JSON.parse(r.body!)),
    ).toEqual([{ path }]);
  }
});

test('switching project during a fetch drops the remaining files and the readback', async () => {
  const app = await open('./media-state-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base('editor') + 'fetch_media']: ok([], 700),
    },
  });
  await app.keyboard.press('f6');
  await app.waitUntil(() => app.requests().some((r) => r.url === base('editor') + 'fetch_media'));
  await app.keyboard.press('f7');
  await app.wait(850);
  const calls = app.requests().filter((r) => /fetch_media|media_state/.test(r.url));
  expect(calls.map((r) => [r.url, JSON.parse(r.body!)])).toEqual([[base('editor') + 'fetch_media', { path, background: true }]]);
  expect(app.shows('text:editor/file/unknown')).toBe(true);
});

test('a delayed composition read keeps newer download progress, and a project switch discards a late file response', async () => {
  let reads = 0;
  const app = await open('./media-state-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base('editor') + 'media_state']: () => ok([file], reads++ ? 650 : 0),
      ['POST ' + base('new-project') + 'media_state']: ok([]),
    },
  });
  await app.keyboard.press('f8');
  await app.waitFor('text:editor/file/coming');
  await app.keyboard.press('f11');
  await app.waitUntil(() => reads === 2);
  await app.keyboard.press('f9');
  await app.waitFor('text:editor/waiting/0.45');
  await app.wait(750);
  expect(app.shows('text:editor/waiting/0.45')).toBe(true);
  await app.keyboard.press('f10');
  await app.waitUntil(() => reads >= 3);
  await app.keyboard.press('f7');
  await app.wait(750);
  expect(app.shows('text:editor/file/coming')).toBe(false);
  expect(app.shows('text:editor/waiting/0.45')).toBe(false);
});

test('a ready file keeps playing and the preview failure chip stays gone after an older failed read arrives', async () => {
  const failed = { ...file, phase: 'failed', preview: 'none', error: 'offline' };
  const ready = { ...file, phase: 'ready', preview: 'plays' };
  let reads = 0;
  const app = await open('./media-state-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base('editor') + 'media_state']: () => {
        reads++;
        return reads <= 2 ? ok([failed], reads === 2 ? 1200 : 0) : ok([ready]);
      },
    },
  });
  await app.keyboard.press('f8');
  await app.waitFor('id:media-retry');
  await app.keyboard.press('f11');
  await app.waitUntil(() => reads === 2);
  // The download has finished: the project's file notification reads the path, then refreshes the composition.
  await app.keyboard.press('f10');
  await app.waitFor('text:editor/file/ready');
  await app.waitUntil(() => !app.shows('id:media-retry'));
  const inputs = app
    .requests()
    .filter((r) => r.url === base('editor') + 'media_state')
    .map((r) => JSON.parse(r.body!));
  expect(inputs.slice(0, 3)).toEqual([{ composition: 'main' }, { composition: 'main' }, { path }]);
  await app.wait(1300);
  expect(app.shows('text:editor/file/ready')).toBe(true);
  expect(app.shows('id:media-retry')).toBe(false);
});

for (const cleanup of ['dismiss', 'linger']) {
  test(`a failed download stays available in its project after ${cleanup} in another project`, async () => {
    const app = await open('./media-state-entry.tsx', {
      platform: 'macos',
      network: {
        ['POST ' + base('editor') + 'fetch_media']: { body: { ok: false, error: 'unavailable', ref: 'E-1234' } },
        ['POST ' + base('editor') + 'media_state']: ok([{ ...file, phase: 'failed', preview: 'none', error: 'unavailable' }]),
      },
    });
    await app.keyboard.press('f1');
    await app.waitFor('text:editor/file/unavailable');
    await app.waitFor('text:editor/job/0');
    await app.keyboard.press('f7');
    await app.waitFor('text:editor/job/-');
    if (cleanup === 'dismiss') await app.keyboard.press('f3');
    else await app.wait(1800);
    await app.keyboard.press('f2');
    expect(app.shows('text:editor/job/0')).toBe(true);
  });
}

test('stop keeps the first live download id in the window that started it', async () => {
  let polls = 0;
  const download = (id: string, status = 'downloading') => ({ id, url: 'later:' + path, label: path, status, received: 17, total: 100, attempt: 1 });
  const app = await open('./media-state-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base('editor') + 'fetch_media']: ok([], 2500),
      ['POST ' + base('other') + 'fetch_media']: ok([], 2500),
      ['POST ' + base('other') + 'downloads']: ok([download('other-id')]),
      ['POST ' + base('editor') + 'downloads']: (r) => {
        if (JSON.parse(r.body!).cancel) return ok(download('editor-id', 'cancelled'));
        polls++;
        return ok([polls === 1 ? download('old', 'failed') : download('another-live-id'), download('editor-id')]);
      },
    },
  });
  await app.keyboard.press('f5');
  await app.waitUntil(() => polls >= 2);
  await app.keyboard.press('f4');
  await app.waitUntil(() => app.requests().some((r) => r.body?.includes('cancel')));
  expect(
    app
      .requests()
      .filter((r) => r.body?.includes('cancel'))
      .map((r) => [r.url, JSON.parse(r.body!)]),
  ).toEqual([[base('editor') + 'downloads', { cancel: 'editor-id' }]]);
});

test('the preview retries two failed files once when pressed twice during an automatic fetch', async () => {
  const next = 'media/next.webp';
  const files = [path, next].map((path) => ({ ...file, path, phase: 'failed', preview: 'none', error: 'offline' }));
  const background: boolean[] = [];
  const requests: string[] = [];
  const app = await open('./media-state-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base('editor') + 'media_state']: (r) => {
        const input = JSON.parse(r.body!);
        return ok(files.filter((f) => !input.path || input.path === f.path));
      },
      ['POST ' + base('editor') + 'fetch_media']: (r) => {
        const { path, background: later } = JSON.parse(r.body!);
        background.push(later);
        requests.push(path);
        if (requests.length <= 2) return { body: { ok: false, error: 'offline', ref: 'E-1234' } };
        return ok([{ path, kind: 'image', name: path.split('/').pop() }], 600);
      },
    },
  });
  await app.keyboard.press('f6');
  await app.waitFor('text:editor/file/offline');
  await app.keyboard.press('f8');
  await app.waitFor('id:media-retry');
  // An automatic pass while the jobs are failed leaves both for the person.
  await app.keyboard.press('f6');
  expect(requests).toEqual([path, next]);
  await app.press('id:media-retry');
  await app.press('id:media-retry');
  await app.keyboard.press('f6');
  await app.waitUntil(() => requests.length >= 4);
  await app.wait(700);
  expect(requests).toEqual([path, next, path, next]);
  expect(background).toEqual([true, true, false, false]);
});

test('an older progress snapshot cannot replace a paused download or lose its retained bytes', async () => {
  let polls = 0;
  const app = await open('./media-state-entry.tsx', {
    platform: 'macos',
    locale: 'zh-CN',
    clock: {},
    network: {
      ['POST ' + base('editor') + 'fetch_media']: ok([], 60000),
      ['POST ' + base('editor') + 'downloads']: () => {
        const revision = ++polls === 1 ? 1 : polls === 2 ? 3 : 2;
        return ok([
          {
            id: 'a',
            url: 'later:' + path,
            label: path,
            revision,
            status: revision === 2 ? 'downloading' : 'queued',
            received: revision === 1 ? 0 : 45,
            total: 100,
            attempt: 1,
          },
        ]);
      },
    },
  });
  const clock = app.clock!;
  clock.pause();
  await app.keyboard.press('f1');
  await clock.runFor(350);
  expect(app.shows('text:排队中，先下载更急的')).toBe(true);
  await clock.runFor(1000);
  expect(polls >= 3).toBe(true);
  expect(app.shows('text:已暂停，先下载更急的（已保留 45 B）')).toBe(true);
});
