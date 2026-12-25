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
