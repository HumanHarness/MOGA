import { expect, open, test, type StubRequest } from 'nsh/test';

const editor = 'http://127.0.0.1:8790/p/editor/api/ops/';
const routes = (delay = 0) =>
  Object.fromEntries(
    ['editor', 'other', 'replacement'].flatMap((id) => {
      const base = editor.replace('/editor/', '/' + id + '/');
      return [
        [
          'POST ' + base + 'upload_part',
          ({ body }: StubRequest) => {
            const p = JSON.parse(body!);
            return { delay, body: { ok: true, result: { upload: p.upload, bytes: p.offset + atob(p.data).length } } };
          },
        ],
        [
          'POST ' + base + 'import_file',
          ({ body }: StubRequest) => {
            const input = JSON.parse(body!);
            const name = input.name ?? input.path.split('/').pop();
            const id = name.split('.')[0];
            return { delay, body: { ok: true, result: { kind: 'audio', name, path: 'media/' + name, id, src: 'media:' + id } } };
          },
        ],
      ] as const;
    }),
  );
const first = { name: 'first.wav', data: new Uint8Array([1]) };
const large = { name: 'large.wav', data: new Uint8Array(4 * 1024 * 1024 + 1) };

test('picked files send small bytes directly, then parts and the final import in picker order in their window', async () => {
  const app = await open('./file-import-entry.tsx', { platform: 'macos', network: routes() });
  app.onPick(() => [first, large]);
  await app.keyboard.press('f5');
  await app.waitFor('text:done/first.wav,large.wav jobs/2', { timeout: 20000 });
  const calls = app.requests().filter((r) => /api\/ops\/(upload_part|import_file)$/.test(r.url));
  expect(calls.map((r) => r.url)).toEqual(['import_file', 'upload_part', 'upload_part', 'import_file'].map((op) => editor + op));
  const [small, a, b, final] = calls.map((r) => JSON.parse(r.body!));
  expect(app.shows('text:announced/editor/first.wav,large.wav')).toBe(true);
  expect(small).toEqual({ name: first.name, data: 'AQ==' });
  expect([a.offset, b.offset, b.upload]).toEqual([0, 4 * 1024 * 1024, a.upload]);
  expect(final).toEqual({ name: large.name, upload: a.upload });
});

test('replacing the project before the picker returns discards its selection', async () => {
  const app = await open('./file-import-entry.tsx', { platform: 'macos', network: routes() });
  app.onPick(() => [first]);
  await app.keyboard.press('f6');
  await app.waitFor('text:done/ jobs/0');
  expect(app.requests().some((r) => r.url.endsWith('/import_file'))).toBe(false);
});

test('switching projects after a native path was sent drops the next file and result', async () => {
  const app = await open('./file-import-entry.tsx', { platform: 'macos', network: routes(850) });
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.requests().some((r) => r.url === editor + 'import_file'));
  await app.keyboard.press('f7');
  await app.waitFor('text:done/ jobs/0');
  const calls = app.requests().filter((r) => r.url.endsWith('/import_file'));
  expect(calls.map((r) => [r.url, JSON.parse(r.body!)])).toEqual([[editor + 'import_file', { path: '/tmp/first sound.wav' }]]);
});

test('a late successful save of small bytes cannot announce the file or start the next import in the replacement project', async () => {
  const app = await open('./file-import-entry.tsx', { platform: 'macos', network: routes(1000) });
  app.onPick(() => [first, { ...first, name: 'next.wav' }]);
  await app.keyboard.press('f4');
  await app.waitUntil(() => app.requests().some((r) => r.url === editor + 'import_file'));
  await app.keyboard.press('f7');
  expect(app.shows('text:waiting jobs/0')).toBe(true);
  await app.waitFor('text:done/ jobs/0');
  expect(app.shows('text:announced/')).toBe(true);
  expect(
    app
      .requests()
      .filter((r) => r.url.endsWith('/import_file'))
      .map((r) => r.url),
  ).toEqual([editor + 'import_file']);
});

test('switching the same window while the second part is in flight hides the batch immediately and prevents the third part and import', async () => {
  const part = 4 * 1024 * 1024;
  const network = routes();
  network['POST ' + editor + 'upload_part'] = ({ body }: StubRequest) => {
    const { offset, upload } = JSON.parse(body!);
    return { delay: offset === part ? 1200 : 0, body: { ok: true, result: { upload, bytes: offset + part } } };
  };
  const app = await open('./file-import-entry.tsx', { platform: 'macos', network });
  app.onPick(() => [{ name: 'switch.png', data: new Uint8Array(2 * part + 1) }, first]);
  await app.keyboard.press('f4');
  const writes = () => app.requests().filter((r) => /\/(upload_part|import_file)$/.test(r.url));
  await app.waitUntil(() => writes().length === 2, { timeout: 15000 });
  await app.keyboard.press('f7');
  expect(app.shows('text:waiting jobs/0')).toBe(true);
  await app.waitFor('text:done/ jobs/0');
  expect(app.shows('text:announced/')).toBe(true);
  expect(writes().map((r) => [r.url, JSON.parse(r.body!).offset])).toEqual([
    [editor + 'upload_part', 0],
    [editor + 'upload_part', part],
  ]);
});

const ok = (result: unknown, delay = 0) => ({ body: { ok: true, result }, delay });
const replacement = editor.replace('/editor/', '/replacement/');
const list = (folder: string) => ({ folder, folders: [], items: [], counts: {}, tags: [] });

test('a stale project summary after import cannot open or upgrade the replacement project', async () => {
  const app = await open('./file-import-refresh-entry.tsx', {
    platform: 'macos',
    network: {
      ...routes(),
      ['POST ' + editor + 'info']: ok({ id: 'editor', compositions: [], needsCompositionFiles: true }, 850),
      ['POST ' + editor + 'browse']: ok(list('old')),
      ['POST ' + replacement + 'browse']: ok(list('new')),
    },
  });
  await app.keyboard.press('f5');
  await app.waitUntil(() => app.requests().some((r) => r.url === editor + 'info'));
  await app.keyboard.press('f7');
  await app.wait(950);
  expect(app.shows('text:info/')).toBe(true);
  expect(app.requests().some((r) => r.url.endsWith('separate_compositions') || r.url === replacement + 'info')).toBe(false);
});

test('a slow library reply and an import failure stay with their project', async () => {
  const app = await open('./file-import-refresh-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + editor + 'import_file']: { delay: 850, body: { ok: false, error: 'Original project refused the import', ref: 'E-1234' } },
      ['POST ' + editor + 'browse']: ok(list('old'), 900),
      ['POST ' + replacement + 'browse']: ok(list('new')),
    },
  });
  await app.keyboard.press('f5');
  await app.waitUntil(() => [editor + 'browse', editor + 'import_file'].every((url) => app.requests().some((r) => r.url === url)));
  await app.keyboard.press('f7');
  await app.waitFor('text:rows/new');
  await app.wait(950);
  expect(app.shows('text:rows/new')).toBe(true);
  expect(app.shows('text:notice/')).toBe(true);
});

test('the import notice switches a clip to its original colours and back, and the picture has its own preset', async () => {
  const clip = { path: '/tmp/camera.mp4', id: 'clip', name: 'camera.mp4', colour: 'logc4-awg4' as string | null };
  const photo = { path: 'media/photo.png', id: 'photo', kind: 'image', colour: null as string | null };
  const app = await open('./file-import-refresh-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + editor + 'import_file']: ok({ ...clip, kind: 'video', autoColour: true }),
      ['POST ' + editor + 'info']: ok({ id: 'editor', compositions: [] }),
      ['POST ' + editor + 'browse']: ok(list('loaded')),
      ['POST ' + editor + 'list_examples']: ok([]),
      ['POST ' + editor + 'list_templates']: ok([]),
      ['POST ' + editor + 'list_references']: () => ok([clip]),
      ['POST ' + editor + 'list_media']: () => ok([photo]),
      ['POST ' + editor + 'interpret_media']: ({ body }: StubRequest) => {
        const input = JSON.parse(body!);
        const file = input.media === 'media:clip' ? clip : photo;
        file.colour = input.colour;
        return ok({ ...file, media: input.media });
      },
    },
  });
  await app.keyboard.press('f6');
  await app.waitFor('text:rows/loaded');
  await app.waitFor('text:clip/logc4-awg4 picture/original');
  await app.keyboard.press('f8');
  await app.waitFor('text:clip/original picture/original');
  await app.keyboard.press('f8');
  await app.waitFor('text:clip/logc4-awg4 picture/original');
  await app.keyboard.press('f10');
  const hold = (id: number) => app.touch([{ id, actions: [{ type: 'down', target: 'id:hold-original' }] }]);
  await app.dragAndHold('id:hold-original', { x: 1, y: 0 });
  await app.waitFor('text:preview/original');
  await app.drop();
  await app.waitFor('text:preview/preset');
  await hold(1);
  await app.waitFor('text:preview/original');
  await app.waitFor('text:clip/logc4-awg4 picture/original');
  await app.touch([{ id: 1, actions: [{ type: 'up' }] }]);
  await app.waitFor('text:preview/preset');
  await hold(2);
  await app.waitFor('text:preview/original');
  await app.keyboard.press('f9');
  await app.waitFor('text:preview/preset');
  await app.touch([{ id: 2, actions: [{ type: 'up' }] }]);
  await app.press('id:colour-picker');
  await app.chooseMenuItem('Panasonic · V-Log / V-Gamut');
  await app.waitFor('text:clip/logc4-awg4 picture/vlog-vgamut');
  await hold(3);
  await app.waitFor('text:preview/original');
  await app.touch([{ id: 3, actions: [{ type: 'cancel' }] }]);
  await app.waitFor('text:preview/preset');
  expect(
    app
      .requests()
      .filter((r) => r.url === editor + 'interpret_media')
      .map((r) => JSON.parse(r.body!)),
  ).toEqual([
    { media: 'media:clip', colour: null },
    { media: 'media:clip', colour: 'logc4-awg4' },
    { media: 'media:photo', colour: 'vlog-vgamut' },
  ]);
});

test('a clip that looks like Log is only hinted at, and its notice opens the curves with its maker’s first', async () => {
  const clip = { path: '/tmp/camera.mp4', id: 'clip', name: 'camera.mp4', colour: null as string | null };
  const app = await open('./file-import-refresh-entry.tsx', {
    platform: 'macos',
    network: {
      ['POST ' + editor + 'import_file']: ok({ ...clip, kind: 'video' }),
      ['POST ' + editor + 'colour_hint']: ok({ media: 'media:clip', path: clip.path, looksLog: true, why: 'flat', maker: 'Panasonic', candidates: [] }),
      ['POST ' + editor + 'info']: ok({ id: 'editor', compositions: [] }),
      ['POST ' + editor + 'browse']: ok(list('loaded')),
      ['POST ' + editor + 'list_examples']: ok([]),
      ['POST ' + editor + 'list_templates']: ok([]),
      ['POST ' + editor + 'list_references']: () => ok([clip]),
      ['POST ' + editor + 'list_media']: ok([]),
      ['POST ' + editor + 'timeline']: ok({ composition: 'parent', duration: 6, fps: 30, compositions: [], tracks: [] }),
      ['POST ' + editor + 'interpret_media']: ({ body }: StubRequest) => {
        clip.colour = JSON.parse(body!).colour;
        return ok({ ...clip, media: 'media:clip' });
      },
    },
  });
  await app.keyboard.press('f6');
  await app.waitFor('text:notice/camera.mp4 looks like Panasonic Log footage. Choose its curve to restore the colours');
  // nothing was set by the hint itself
  expect(app.requests().some((r) => r.url === editor + 'interpret_media')).toBe(false);
  expect(app.shows('text:clip/original picture/original')).toBe(true);
  // its action shows the clip and opens the picker, Panasonic's curve right after the original colours
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.menu() !== null);
  expect(
    app
      .menu()!
      .map((m) => m.label)
      .slice(0, 2),
  ).toEqual(['Use original colours', 'Panasonic · V-Log / V-Gamut']);
  await app.chooseMenuItem('Panasonic · V-Log / V-Gamut');
  await app.waitFor('text:clip/vlog-vgamut picture/original');
  expect(
    app
      .requests()
      .filter((r) => r.url === editor + 'interpret_media')
      .map((r) => JSON.parse(r.body!)),
  ).toEqual([{ media: 'media:clip', colour: 'vlog-vgamut' }]);
});
