// The link drops while the Studio is open (#2815): live sync says on the event stream that its status changed, and the
// rail says 离线 then, not at its own next ask 15 s later.
import { expect, open, test } from 'nsh/test';
import { STATUS_FILE } from '../../core/sync-told.ts';

const project = 'http://127.0.0.1:8790/p/editor/api/';
test('the rail says 离线 as soon as it is told', async () => {
  const live = { room: 'pj-told', state: 'live', rev: 42 };
  const status = { auto: true, signedIn: true, project: 'pj-told', snapshot: null, last: null, syncing: false };
  let now: object = live;
  let tell = false;
  const app = await open('./cloud-told-entry.tsx', {
    platform: 'macos',
    locale: 'zh-CN',
    width: 1100,
    height: 520,
    network: {
      ['POST ' + project + 'ops/cloud_sync_status']: () => ({ body: { ok: true, result: { ...status, liveSync: now } } }),
      // each stream ends and is asked for again: the one opened after the drop tells of it
      ['GET ' + project + 'events']: () => ({ body: tell ? `data: ${JSON.stringify({ file: STATUS_FILE })}\n\n` : '', delay: 300 }),
    },
  });
  await app.waitFor('id:rail-cloud >> text:已同步', { timeout: 5000 });
  now = { ...live, state: 'offline', pending: ['compositions/main.tsx'] };
  tell = true;
  await app.waitFor('id:rail-cloud >> text:离线', { timeout: 6000 });
  expect(app.shows('text:已同步')).toBe(false);
}, 30000);

// A change on its way to the browser's storage (the web version, #2856): every edit is for a moment, so the rail says
// its plain name, never 已同步, and 未保存到本机 only once it lasted; a change storage refused is said at once.
test('the rail says 未保存到本机 only for a write that lasts, or one refused', async () => {
  const live = { room: 'pj-told', state: 'live', rev: 42 };
  const status = { auto: true, signedIn: true, project: 'pj-told', snapshot: null, last: null, syncing: false, liveSync: live };
  let local: object = { state: 'stored' };
  let askedAt = 0;
  let asks = 0;
  const app = await open('./cloud-told-entry.tsx', {
    platform: 'macos',
    locale: 'zh-CN',
    width: 1100,
    height: 520,
    network: {
      ['POST ' + project + 'ops/cloud_sync_status']: () => ((asks++, (askedAt = Date.now())), { body: { ok: true, result: { ...status, local } } }),
      ['GET ' + project + 'events']: () => ({ body: `data: ${JSON.stringify({ file: STATUS_FILE })}\n\n`, delay: 300 }),
    },
  });
  /** 未保存到本机, broken in two to fit the rail */
  const notSaved = () => app.texts().some((t) => t.startsWith('未保存'));
  /** the state storage is in now, once the window has asked for it */
  const now = async (state: string) => {
    local = { state, ...(state === 'unsaved' ? { files: ['compositions/main.tsx'], elsewhere: 0 } : {}) };
    const n = asks;
    await app.waitUntil(() => asks > n, { timeout: 8000 });
    return askedAt;
  };
  await app.waitFor('id:rail-cloud >> text:已同步', { timeout: 5000 });
  const from = await now('pending');
  await app.waitFor('id:rail-cloud >> text:云端', { timeout: 5000 });
  // a look that came late proves nothing
  const [said, synced] = [notSaved(), app.shows('text:已同步')];
  if (Date.now() - from < 1500) expect(said).toBe(false);
  expect(synced).toBe(false);
  await app.waitUntil(notSaved, { timeout: 5000 });
  await now('stored');
  await app.waitFor('id:rail-cloud >> text:已同步', { timeout: 5000 });
  await now('unsaved');
  await app.waitUntil(notSaved, { timeout: 1400 });
}, 40000);

// The window looks about once a second, so two looks in a row can each meet another edit's short write.
test('short writes one after another are never said as one that lasts', async () => {
  const status = { auto: true, signedIn: true, project: 'pj-told', snapshot: null, last: null, syncing: false };
  const live = { room: 'pj-told', state: 'live', rev: 42 };
  let since = 0;
  const app = await open('./cloud-told-entry.tsx', {
    platform: 'macos',
    locale: 'zh-CN',
    width: 1100,
    height: 520,
    network: {
      // each look meets a new edit, on its way to storage and to the room
      ['POST ' + project + 'ops/cloud_sync_status']: () => (
        since++,
        { body: { ok: true, result: { ...status, liveSync: { ...live, unconfirmed: ['compositions/main.tsx'], since }, local: { state: 'pending', since } } } }
      ),
      ['GET ' + project + 'events']: () => ({ body: `data: ${JSON.stringify({ file: STATUS_FILE })}\n\n`, delay: 300 }),
    },
  });
  await app.waitFor('id:rail-cloud >> text:云端', { timeout: 5000 });
  for (const end = Date.now() + 4000; Date.now() < end; await app.wait(100))
    expect(app.texts().some((t) => t.startsWith('未保存') || t === '待确认' || t === '已同步')).toBe(false);
  expect(since).toBeGreaterThan(2);
}, 30000);
