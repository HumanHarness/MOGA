import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const file = {
  src: 'media:abc',
  path: 'media/cup.png',
  name: 'cup.png',
  kind: 'image',
  bytes: 1,
  uses: [{ composition: 'cup', elements: [] }],
  from: { package: 'cups', version: '1.0.0' },
};
const ok = (result: unknown) => ({ body: { ok: true, result } });

test('picker cancellation writes nothing and a large replacement uploads and refreshes in the window that picked it', async () => {
  let linked = false;
  const app = await open('./missing-media-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base + 'missing_media']: () => ok(linked ? [] : [file]),
      ['POST ' + base + 'upload_part']: ok({}),
      ['POST ' + base + 'relink_media']: () => {
        linked = true;
        return ok({ src: file.src, id: 'abc', name: 'found.png', path: 'media/found.png', also: [] });
      },
      ...Object.fromEntries(['list_examples', 'list_media', 'list_references'].map((name) => ['POST ' + base + name, ok([])])),
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:missing-relink-cup.png');
  await app.press('id:missing-relink-cup.png');
  expect(app.picks()).toHaveLength(1);
  expect(app.requests().some((r) => /relink_media|upload_part/.test(r.url))).toBe(false);
  const part = 4 * 1024 * 1024;
  app.onPick(() => [{ name: 'found.png', data: new Uint8Array(part + 1) }]);
  await app.keyboard.press('f7');
  await app.waitFor('text:editor/Relinked: cup.png', { timeout: 20000 });
  await app.waitFor('text:Nothing is missing');
  expect(app.shows('text:other/')).toBe(true);
  const calls = app.requests();
  expect(calls.some((r) => r.url.includes('/p/other/'))).toBe(false);
  const parts = calls.filter((r) => r.url === base + 'upload_part').map((r) => JSON.parse(r.body!));
  expect(parts.map((p) => p.offset)).toEqual([0, part]);
  expect(parts[1].upload).toBe(parts[0].upload);
  expect(calls.filter((r) => r.url === base + 'relink_media').map((r) => JSON.parse(r.body!))).toEqual([
    { media: 'media:abc', upload: parts[0].upload, name: 'found.png' },
  ]);
});

test('a download error retains its reference in the window that opened Missing files', async () => {
  const app = await open('./missing-media-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base + 'missing_media']: ok([file]),
      ['POST ' + base + 'refetch_media']: { delay: 650, body: { ok: false, error: 'File unavailable', ref: 'E-1234' } },
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:missing-refetch-cup.png');
  await app.press('id:missing-refetch-cup.png');
  await app.keyboard.press('f6');
  await app.waitFor('text:E-1234');
  expect(app.shows('text:File unavailable')).toBe(true);
  expect(app.shows('text:other/')).toBe(true);
  expect(
    app
      .requests()
      .filter((r) => r.url === base + 'refetch_media')
      .map((r) => JSON.parse(r.body!)),
  ).toEqual([{ media: 'media:abc' }]);
});

test('a missing file from an older read stays gone after the project refreshes', async () => {
  let reads = 0;
  const app = await open('./missing-media-entry.tsx', {
    platform: 'macos',
    network: { ['POST ' + base + 'missing_media']: () => (++reads === 1 ? { ...ok([file]), delay: 750 } : ok([])) },
  });
  await app.keyboard.press('f5');
  await app.waitUntil(() => reads === 1);
  await app.keyboard.press('f8');
  await app.waitUntil(() => reads === 2);
  await app.wait(850);
  expect(app.shows('text:Nothing is missing')).toBe(true);
  expect(app.shows('text:editor/')).toBe(true);
});

test('changing project during the first upload part stops the remaining parts and the relink', async () => {
  const app = await open('./missing-media-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + base + 'missing_media']: ok([file]),
      ['POST ' + base + 'upload_part']: { ...ok({}), delay: 700 },
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:missing-relink-cup.png');
  app.onPick(() => [{ name: 'found.png', data: new Uint8Array(4 * 1024 * 1024 + 1) }]);
  await app.keyboard.press('f7');
  await app.waitUntil(() => app.requests().some((r) => r.url === base + 'upload_part'));
  await app.keyboard.press('f9');
  await app.wait(800);
  expect(
    app
      .requests()
      .filter((r) => /upload_part|relink_media/.test(r.url))
      .map((r) => r.url),
  ).toEqual([base + 'upload_part']);
});
