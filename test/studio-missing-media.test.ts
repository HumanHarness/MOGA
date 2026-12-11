// pnpm studio:web && node --import ./test/home.ts --test --test-force-exit test/studio-missing-media.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { launch, openStudio, serveDesktop } from '../scripts/ui-perf/studio.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { tmpProject } from './helpers.ts';

test('the Studio opens Missing files, relinks a picked picture and downloads a missing video again', { timeout: 180_000 }, async (t) => {
  const hub = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'local' });
  t.after(() => {
    hub.server.close();
  });
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  process.env.MOGA_HUB_URL = hub.url;
  process.env.MOGA_HUB_TOKEN = 'local';
  const source = createContext(tmpProject('sample'));
  t.after(() => source.renderer.close());
  const name = 'missing-files-sample';
  await registry.run('hub_publish', { whole_project: true, name, version: '1.0.0', preview: false }, source);
  const opened = (await registry.run('hub_import', { name }, source)) as { dir: string };
  const copy = createContext(opened.dir);
  t.after(() => copy.renderer.close());
  await registry.run('fetch_media', {}, copy);
  for (const file of ['coffee.webp', 'studio-take.webm']) fs.unlinkSync(path.join(opened.dir, 'media', file));
  const server = await serveDesktop(opened.dir);
  t.after(server.close);
  const list = async () => {
    const reply = await (await requestOperation(server.base, 'missing_media', {})).json();
    assert.ok(reply.ok);
    return reply.result;
  };
  const [picture, video] = await list();
  assert.equal(picture.name, 'coffee.webp');
  assert.equal(video.from?.package, name);
  const browser = await launch('chromium');
  t.after(() => browser.close());
  const { page } = await openStudio(browser, server.base, { engine: 'chromium', served: true, project: opened.dir });
  await page.getByTestId('notice-action').filter({ hasText: '处理' }).click();
  const dialog = page.getByTestId('missing-dialog');
  const history = () => requestOperation(server.base, 'history', {}).then((r) => r.json());
  const before = await history();
  assert.ok(before.ok && picture.id);
  const chooser = page.waitForEvent('filechooser');
  const relinked = page.waitForResponse((r) => r.url().endsWith('/api/ops/relink_media'));
  await dialog.getByTestId('missing-relink-coffee.webp').click();
  await (await chooser).setFiles({ name: 'found.webp', mimeType: 'image/webp', buffer: fs.readFileSync(path.join(source.project.dir, 'media/coffee.webp')) });
  assert.deepEqual(await (await relinked).json(), {
    ok: true,
    result: { src: picture.src, id: picture.id, path: 'media/found.webp', name: 'found.webp', also: [] },
  });
  await dialog.getByTestId('missing-coffee.webp').waitFor({ state: 'detached' });
  assert.deepEqual(await list(), [video]);
  assert.deepEqual(await history(), before, 'the replacement changes only the file named by this id');
  const refetched = page.waitForResponse((r) => r.url().endsWith('/api/ops/refetch_media'));
  await dialog.getByTestId('missing-refetch-studio-take.webm').click();
  assert.deepEqual(await (await refetched).json(), { ok: true, result: { src: video.src, path: video.path } });
  await dialog.getByText('没有丢失的素材').first().waitFor();
  assert.deepEqual(await list(), []);
  assert.deepEqual(await history(), before);
  for (const [restored, original] of [
    ['found.webp', picture.name],
    [video.name, video.name],
  ]) {
    const bytes = await fetch(server.base + '/media/' + restored);
    assert.ok(bytes.ok);
    assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), fs.readFileSync(path.join(source.project.dir, 'media', original)));
  }
});
