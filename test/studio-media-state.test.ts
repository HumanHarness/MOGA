// pnpm studio:web && node --import ./test/home.ts --test --test-force-exit test/studio-media-state.test.ts
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { addLater } from '../ops/media-later.ts';
import { launch, openStudio, serveDesktop } from '../scripts/ui-perf/studio.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { REPO } from './helpers.ts';

for (const entry of ['media-retry', 'media-wait-retry', 'import-retry-cup.webp', 'cloud-file-retry', 'import-stop-cup.webp'])
  test(`the cloud panel sees progress and ${entry} operates on its download`, { timeout: 180_000 }, async (t) => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'media-state-'));
    const bytes = fs.readFileSync(path.join(REPO, 'examples/sample/media/coffee.webp'));
    const hash = (b: Buffer) => 'sha256-' + createHash('sha256').update(b).digest('hex');
    const half = Math.floor(bytes.length / 2);
    const parts = [bytes.subarray(0, half), bytes.subarray(half)];
    const chunks = parts.map(hash);
    let secondRequested!: () => void;
    const second = new Promise<void>((resolve) => {
      secondRequested = resolve;
    });
    let retryRequested!: () => void;
    const retryChunk = new Promise<void>((resolve) => {
      retryRequested = resolve;
    });
    let secondCalls = 0;
    let sendRest: (() => void) | undefined;
    const hub = http.createServer((req, res) => {
      const index = chunks.indexOf(req.url?.split('?')[0]?.slice('/v1/chunks/'.length) ?? '');
      const part = parts[index];
      if (!part) {
        res.writeHead(404).end();
        return;
      }
      if (index === 0) res.writeHead(200, { 'content-length': part.length }).end(part);
      else {
        secondCalls++;
        sendRest = secondCalls === 1 ? () => res.writeHead(404).end('unavailable') : () => res.end(part);
        if (secondCalls === 1) secondRequested();
        else retryRequested();
      }
    });
    await new Promise<void>((r) => hub.listen(0, '127.0.0.1', r));
    t.after(() => {
      hub.closeAllConnections();
      hub.close();
    });
    const url = `http://127.0.0.1:${(hub.address() as AddressInfo).port}`;
    process.env.MOGA_HUB_URL = url;
    const file = 'media/cup.webp';
    fs.mkdirSync(path.join(project, 'compositions'));
    fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Media state' }));
    fs.writeFileSync(
      path.join(project, 'compositions/main.json'),
      JSON.stringify({
        version: 2,
        meta: { width: 320, height: 180, duration: 2, fps: 30 },
        elements: [{ id: 'cup', type: 'image', props: { src: '/' + file, w: 120, h: 90 } }],
      }),
    );
    addLater(project, [{ path: file, size: bytes.length, from: { package: 'cup', hub: url, sha256: hash(bytes), chunks } }]);
    const server = await serveDesktop(project);
    t.after(server.close);
    const browser = await launch('chromium');
    t.after(() => browser.close());
    const { page } = await openStudio(browser, server.base, { engine: 'chromium', served: true, project });
    if (entry === 'cloud-file-retry') {
      // Expose the live project's panel. File status, the download and its bytes still come from moga serve.
      await page.route('**/api/ops/cloud_sync_status', (route) =>
        route.fulfill({
          json: {
            ok: true,
            result: {
              auto: false,
              live: true,
              liveSync: { state: 'live', room: 'cup', rev: 1 },
              signedIn: true,
              project: 'cup',
              snapshot: null,
              last: null,
            },
          },
        }),
      );
    }
    const chip = page.getByTestId('media-chip').first();
    await chip.waitFor();
    await second;
    const response = page.waitForResponse((r) => r.url().endsWith('/api/ops/media_state') && r.request().postData() === '{}');
    await page.getByTestId('rail-cloud').first().click();
    const progress = await (await response).json();
    assert.ok(progress.ok);
    assert.deepEqual(progress.result, [
      { path: file, phase: 'downloading', preview: 'waits', kind: 'image', size: bytes.length, received: Math.floor(bytes.length / 2) },
    ]);
    if (entry === 'import-stop-cup.webp') {
      const before = await (await requestOperation(server.base, 'downloads', {})).json();
      assert.ok(before.ok);
      const group = before.result.find((d) => d.url === 'later:' + file)!;
      await page.keyboard.press('Escape');
      await page.getByTestId('rail-library').first().click();
      const [stopped, transfer] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/ops/downloads') && r.request().postDataJSON().cancel === group.id),
        page.waitForResponse((r) => r.url().endsWith('/api/ops/fetch_media')),
        page.getByTestId(entry).first().click(),
      ]);
      assert.equal((await stopped.json()).result.id, group.id);
      const failure = await transfer.json();
      assert.match(failure.error, /cancelled/i);
      assert.match(failure.ref, /^E-/);
      const after = await (await requestOperation(server.base, 'downloads', {})).json();
      assert.ok(after.ok);
      assert.equal(after.result.find((d) => d.id === group.id)?.status, 'cancelled');
      await page.getByTestId('importing-cup.webp').first().waitFor({ state: 'hidden', timeout: 5000 });
      assert.deepEqual(await (await requestOperation(server.base, 'fetch_media', { list: true })).json(), {
        ok: true,
        result: [{ path: file, size: bytes.length, kind: 'image' }],
      });
      return;
    }
    sendRest!();
    if (entry !== 'cloud-file-retry') await page.keyboard.press('Escape');
    await page.getByTestId('media-retry').first().waitFor();
    if (entry === 'media-wait-retry' || entry === 'import-retry-cup.webp') {
      await page.getByTestId('rail-library').first().click();
      if (entry === 'media-wait-retry') await page.getByTestId('importing-cup.webp').first().click();
    }
    const retry = page.getByTestId(entry).first();
    await retry.waitFor();
    let fetches = 0;
    page.on('request', (req) => {
      if (req.url().endsWith('/api/ops/fetch_media')) fetches++;
    });
    await Promise.all([page.waitForRequest((r) => r.url().endsWith('/api/ops/fetch_media'), { timeout: 5000 }), retry.click()]);
    await retryChunk;
    sendRest!();
    await retry.waitFor({ state: 'hidden' });
    assert.equal(fetches, 1);
    assert.equal(secondCalls, 2);
    await chip.waitFor({ state: 'hidden' });
    assert.deepEqual(await (await requestOperation(server.base, 'media_state', { composition: 'main' })).json(), {
      ok: true,
      result: [{ path: file, phase: 'ready', preview: 'plays', kind: 'image', size: bytes.length }],
    });
    assert.deepEqual(Buffer.from(await (await fetch(server.base + '/' + file)).arrayBuffer()), bytes);
  });
