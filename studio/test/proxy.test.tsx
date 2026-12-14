import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/api/ops/';
const endpoint = (name: string) => 'POST ' + base + name;
const ok = (result: unknown, delay = 0) => ({ body: { ok: true, result }, delay });
const prefs = { mode: 'auto', size: 'auto', effectiveSize: 720, format: 'h264', formats: { h264: true, prores: false, dnxhr: false } };
const job = {
  id: 'proxy-1',
  kind: 'proxy',
  input: { src: 'media/river.mp4', size: 720, format: 'h264' },
  status: 'running',
  stage: 'queued',
  reason: 'memory',
  done: 0,
  total: 0,
  started: '2026-12-15',
};
const network = {
  [endpoint('proxy_settings')]: ok(prefs),
  [endpoint('jobs')]: ok([job]),
  [endpoint('proxy_demand')]: ok({ effectiveSize: 720 }),
  [endpoint('media_state')]: ok([{ path: 'media/river.mp4', kind: 'video', phase: 'ready', preview: 'plays', size: 123 }]),
};

test('a proxy job follows the event stream through validation, even over a late reconnect snapshot', async () => {
  const app = await open('./proxy-entry.tsx', { width: 800, height: 900, locale: 'zh-CN', network: { ...network, [endpoint('jobs')]: ok([job], 400) } });
  await app.waitFor('id:proxy-status');
  await app.press('id:preview-quality');
  await app.waitFor('id:proxy-job');
  expect(app.texts().some((s) => s.includes('等待可用内存'))).toBe(true);
  await app.keyboard.press('f9');
  await app.keyboard.press('f5');
  await app.wait(500);
  expect(app.texts().some((s) => s.includes('42/100'))).toBe(true);
  await app.keyboard.press('f6');
  expect(app.shows('id:proxy-status')).toBe(true);
  await app.keyboard.press('f7');
  await app.waitUntil(() => !app.shows('id:proxy-status'));
  expect(app.texts().some((s) => s.includes('1280 × 720'))).toBe(true);
});

test('proxy demand follows the settled playhead, taking only the first visible need of each source', async () => {
  const app = await open('./proxy-entry.tsx', { network });
  const demands = () =>
    app
      .requests()
      .filter((r) => r.url === base + 'proxy_demand')
      .map((r) => JSON.parse(r.body!));
  await app.waitUntil(() => demands().length > 0);
  expect(demands()[0].clips).toEqual([
    { src: 'media/river.mp4', at: 0 },
    { src: 'media/birds.mp4', at: 5 },
  ]);
  await app.keyboard.press('f8');
  await app.waitUntil(() => demands().at(-1).clips[0].src === 'media/birds.mp4');
  expect(demands().at(-1).clips).toEqual([
    { src: 'media/birds.mp4', at: 0 },
    { src: 'media/river.mp4', at: 4 },
  ]);
});

test('a queued proxy can be stopped and retried without dismissing the failure', async () => {
  const app = await open('./proxy-entry.tsx', {
    width: 800,
    height: 900,
    locale: 'en',
    network: {
      ...network,
      [endpoint('cancel')]: ok({ ...job, status: 'cancelled' }),
      [endpoint('create_proxy')]: ok({ ...job, id: 'proxy-2', status: 'failed', error: 'encoder failed' }),
    },
  });
  await app.waitFor('id:proxy-status');
  await app.press('id:preview-quality');
  await app.waitFor('id:proxy-action');
  await app.press('id:proxy-action');
  await app.waitFor('text:Retry');
  await app.press('id:proxy-action');
  await app.waitFor('text:encoder failed');
  await app.waitFor('text:The original can still play.');
  expect(
    app
      .requests()
      .filter((r) => /\/(cancel|create_proxy)$/.test(r.url))
      .map((r) => JSON.parse(r.body!)),
  ).toEqual([{ job: 'proxy-1' }, { src: 'media/river.mp4' }]);
});

test('a saved native format offers H.264 and a keyboard choice changes only its own preference', async () => {
  const app = await open('./proxy-entry.tsx', {
    width: 800,
    height: 900,
    locale: 'en',
    network: {
      ...network,
      [endpoint('proxy_settings')]: ok({ ...prefs, format: 'prores' }),
    },
  });
  await app.waitFor('id:proxy-status');
  await app.press('id:preview-quality');
  await app.waitFor('id:proxy-h264');
  await app.press('id:proxy-h264');
  await app.press('id:proxy-mode');
  await app.waitFor('text:Prefer originals');
  await app.keyboard.press('ArrowDown');
  await app.keyboard.press('Enter');
  await app.press('id:proxy-size');
  await app.press('text:1080p');
  const writes = () =>
    app
      .requests()
      .filter((r) => r.url === base + 'proxy_settings' && r.body !== '{}')
      .map((r) => JSON.parse(r.body!));
  await app.waitUntil(() => writes().length >= 3);
  expect(writes()).toEqual([{ format: 'h264' }, { mode: 'original' }, { size: 1080 }]);
});
