// The rail's cloud and its panel while the room has not confirmed this copy's changes (#2051), light and dark, 简体中文,
// from a set status (no server): a change sent with no answer yet (待确认), files saved here and not sent (待上传),
// offline with both, and media waiting for an encrypted project's key (待解锁). Never 已同步 until the room has every change. And the room's refusal, worded with the next step,
// with the files it left here named, and 重新连接 with when it comes back by itself.
// nsh test --target web test/cloud-waiting-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const editor = 'http://127.0.0.1:8790/p/editor/api/ops/';
const live = { room: 'pj-wait', state: 'live', rev: 42 };
const states = {
  unconfirmed: { ...live, unconfirmed: ['compositions/intro.tsx'] },
  pending: { ...live, pending: ['compositions/intro.tsx', 'moga.json'] },
  busy: { ...live, state: 'error', joining: true, error: 'Another process is syncing this copy.', code: 'sync/copy_busy' },
  review: { ...live, fenced: [{ ask: 'a', chat: 'c', dir: '.moga/fenced/a', files: ['compositions/main.tsx'], review: ['compositions/main.tsx'] }] },
  access: { ...live, state: 'error', error: 'this project is not yours', code: 'sync/access_ended' },
  refused: { ...live, state: 'error', error: 'this project is not yours', code: 'sync/access_ended', pending: ['compositions/intro.tsx'] },
  offline: { ...live, state: 'offline', unconfirmed: ['compositions/intro.tsx'], pending: ['compositions/outro.tsx', 'TASTE.md'] },
  // an end-to-end encrypted project's media, with no key on this device: it waits for the key, not 待上传
  locked: { ...live, pending: ['media/launch.mp4', 'TASTE.md'], locked: ['media/launch.mp4'] },
};
const words = {
  busy: '出错',
  review: '检查文件',
  unconfirmed: '待确认',
  pending: '待上传',
  access: '出错',
  refused: '出错',
  offline: '离线',
  locked: '待解锁',
};

for (const [name, liveSync] of Object.entries(states) as [keyof typeof states, object][])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`cloud ${name} ${colorScheme}`, async () => {
      const status = { auto: true, signedIn: true, project: 'pj-wait', snapshot: null, last: null, syncing: false, liveSync };
      const app = await open('./cloud-waiting-entry.tsx', {
        locale: 'zh-CN',
        width: 1100,
        height: 520,
        colorScheme,
        network: {
          ['POST ' + editor + 'cloud_sync_status']: { body: { ok: true, result: status } },
          ['POST ' + editor + 'media_state']: { body: { ok: true, result: [] } },
          ['POST ' + editor + 'cloud_projects']: { body: { ok: true, result: { projects: [], used: 0, quota: null } } },
        },
      });
      await app.waitFor(`id:rail-cloud >> text:${words[name]}`, { timeout: 20000 });
      expect(app.shows('text:已同步')).toBe(false);
      await app.press('id:rail-cloud');
      await app.waitFor('id:cloud-panel', { timeout: 5000 });
      await app.wait(1200);
      await app.screenshot(`../out/pr/cloud-${name}-${colorScheme}.png`);
      if (name === 'offline' || name === 'refused' || name === 'locked') expect(app.shows('id:cloud-waiting')).toBe(true);
      if (name === 'locked') expect(app.shows('text:等待加密密钥')).toBe(true);
      // the room's refusal in the person's language, with what to do next, never its English
      if (name === 'access') expect(app.texts().some((t) => t.includes('not yours'))).toBe(false);
      // turned away for access: it asks again by itself, and 重新连接 asks now (#2042, a member added back)
      expect(app.shows('id:cloud-reconnect')).toBe(name === 'access' || name === 'refused' || name === 'busy');
      if (name === 'busy') {
        expect(app.texts().some((t) => t.includes('另一个进程正在同步此副本'))).toBe(true);
        expect(app.texts().some((t) => t.includes('自动恢复同步'))).toBe(false);
      }
      if (name === 'review') expect(app.texts().some((t) => t.includes('.moga/fenced/a/compositions/main.tsx'))).toBe(true);
      if (name === 'access' || name === 'refused') expect(app.texts().some((t) => t.includes('通常 10 分钟内会自动恢复同步'))).toBe(true);
    }, 60000);

// An undo the room skipped, since another device had changed the value since (#2051): said as such, naming the element
// and pointing to the version history, never as an edit lost to a deletion (离线时改的内容已在另一台设备上删除).
for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud undo skipped ${colorScheme}`, async () => {
    const liveSync = { ...live, undoSkipped: [{ file: 'compositions/intro.tsx', at: 'title/headline', rev: 41 }] };
    const status = { auto: true, signedIn: true, project: 'pj-wait', snapshot: null, last: null, syncing: false, liveSync };
    const app = await open('./cloud-waiting-entry.tsx', {
      locale: 'zh-CN',
      width: 1100,
      height: 520,
      colorScheme,
      network: {
        ['POST ' + editor + 'cloud_sync_status']: { body: { ok: true, result: status } },
        ['POST ' + editor + 'media_state']: { body: { ok: true, result: [] } },
        ['POST ' + editor + 'cloud_projects']: { body: { ok: true, result: { projects: [], used: 0, quota: null } } },
      },
    });
    await app.waitFor('text:撤回没有生效：另一台设备已改过 compositions/intro.tsx 里的 headline，保留了它的改动。可在版本历史里找回。', { timeout: 20000 });
    expect(app.texts().some((t) => t.includes('删除'))).toBe(false);
    await app.wait(600);
    await app.screenshot(`../out/pr/cloud-undo-skipped-${colorScheme}.png`);
  }, 60000);

// The first WAIT_SAY_MS (1.5 s, cloud-sync.tsx) of a change waiting: every edit waits a moment, so the rail says its
// plain name (云端), never 已同步 and not yet 待上传; then the waiting. A status that says nothing waits ends that wait,
// and the next waiting change counts its 1.5 s afresh. In real time (the web's page moves a test clock with its frames
// too, and holding it runs on Windows only): a look within the window counts only when it came in time, measured from
// when the status was asked, which is before it was heard.
const WAIT_SAY_MS = 1500;
test('cloud waiting said only after it lasted', async () => {
  const pending = { auto: true, signedIn: true, project: 'pj-wait', snapshot: null, last: null, syncing: false, liveSync: states.pending };
  const synced = { ...pending, liveSync: live };
  let now: object = pending;
  let asks = 0;
  let askedAt = 0;
  const app = await open('./cloud-waiting-entry.tsx', {
    locale: 'zh-CN',
    width: 1100,
    height: 520,
    network: {
      ['POST ' + editor + 'cloud_sync_status']: () => ((asks++, (askedAt = Date.now())), { body: { ok: true, result: now } }),
      ['POST ' + editor + 'media_state']: { body: { ok: true, result: [] } },
      ['POST ' + editor + 'cloud_projects']: { body: { ok: true, result: { projects: [], used: 0, quota: null } } },
    },
  });
  const rail = (word: string) => app.shows(`id:rail-cloud >> text:${word}`);
  /** waits until the window has asked again (step: what makes it ask), then a moment for the answer */
  const answered = async (step: () => Promise<unknown> = async () => {}) => {
    const n = asks;
    await step();
    await app.waitUntil(() => asks > n, { timeout: 10000 });
    await app.wait(50);
  };
  /** the window from a waiting status heard: the plain name, then 待上传 once it lasted */
  const lasts = async () => {
    let looked = 0;
    for (const at of [0, 600, 1200]) {
      await app.wait(Math.max(0, askedAt + at - Date.now()));
      const plain = rail('云端');
      const said = rail('待上传');
      const synced = app.shows('text:已同步');
      // a look that ended late proves nothing either way; timed after all three, so a stall between them can't fail it
      if (Date.now() - askedAt >= WAIT_SAY_MS) break;
      expect(plain).toBe(true);
      expect(said).toBe(false);
      expect(synced).toBe(false);
      looked++;
    }
    expect(looked).toBeGreaterThan(0);
    await app.waitFor('id:rail-cloud >> text:待上传', { timeout: 5000 });
  };
  await answered();
  await lasts();
  // the room has it all (asked at once as the panel opens), then another change waits (the panel's next ask, at 2 s)
  now = synced;
  await answered(() => app.press('id:rail-cloud'));
  await app.waitFor('id:rail-cloud >> text:已同步', { timeout: 5000 });
  now = pending;
  await answered();
  await lasts();
}, 60000);
