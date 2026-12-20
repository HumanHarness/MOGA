// Importing from the Marketplace is a download, and its card says where it is: how far, a lost connection tried again,
// stopped by the person, or given up, when why stays on the card with a retry. Several come in at once; a package's own
// items go one after another, as the server lists a package's download by the package alone.
//   nsh test test/market-import.test.tsx
import { expect, open, test, type StubRequest } from 'nsh/test';

const ops = 'http://127.0.0.1:8790/p/editor/api/ops/';
const GAVE_UP = {
  ok: false,
  error: 'could not download @moga/film@1.0.0 after 6 tries: the connection failed',
  code: 'download/gave_up',
  args: { tries: '6' },
};

test('each card shows its own download, stops it, and keeps one that failed', async () => {
  const live: Record<string, unknown>[] = [];
  const cancelled: string[] = [];
  const imports: string[] = [];
  let filmWorks = false;
  const download = (name: string, p: object = {}) => ({
    id: `d-${name}`,
    url: `hub:@moga/${name}`,
    label: name,
    status: 'downloading',
    received: 45 * 1024,
    total: 100 * 1024,
    attempt: 1,
    rate: 0,
    resumedFrom: 0,
    started: '2026-12-20T00:00:00Z',
    ...p,
  });
  const app = await open('./market-import-entry.tsx', {
    clock: {},
    locale: 'zh-CN',
    platform: 'macos',
    width: 720,
    height: 420,
    network: {
      ['POST ' + ops + 'downloads']: ({ body }: StubRequest) => {
        const { cancel } = JSON.parse(body || '{}') as { cancel?: string };
        if (cancel) {
          cancelled.push(cancel);
          for (const d of live) if (d.id === cancel) d.status = 'cancelled';
        }
        return { body: { ok: true, result: cancel ? live.find((d) => d.id === cancel) : live } };
      },
      ['POST ' + ops + 'hub_import']: ({ body }: StubRequest) => {
        const i = JSON.parse(body!) as { name: string; items?: string[] };
        imports.push([i.name, ...(i.items ?? [])].join(' '));
        if (i.name === '@moga/film') return filmWorks ? { delay: 100, body: { ok: true, result: {} } } : { delay: 100, status: 400, body: GAVE_UP };
        if (i.name === '@moga/looks') return { delay: 180000, body: { ok: true, result: {} } };
        return { delay: 60000, body: { ok: false, code: 'download/cancelled', error: 'the download was cancelled' } };
      },
    },
  });
  const clock = app.clock!;
  clock.pause();
  const said = async (part: string) => {
    for (let n = 0; n < 20 && !app.texts().some((t) => t.includes(part)); n++) await clock.runFor(300);
    expect(app.texts().some((t) => t.includes(part))).toBe(true);
  };

  live.push(download('looks'));
  await app.press('id:item-import-lut-warm');
  await said('45%');
  // the same package's next item waits; another package's is not held up, and neither is a whole package
  await app.press('id:item-import-lut-cool');
  await said('等待');
  await app.press('id:item-import-lut-film');
  // given up: why stays on the card, in the person's language
  await said('试了 6 次');
  live.push(download('callouts', { status: 'retrying', attempt: 3 }));
  await app.press('id:online-import-@moga/callouts');
  await said('第 3 次');
  expect(imports).toEqual(['@moga/looks lut:warm', '@moga/film lut:film', '@moga/callouts']);

  // the one that waits leaves at once, and stops nobody else's download
  await app.press('id:card-stop-item-lut-cool');
  await app.waitFor('id:item-import-lut-cool');
  expect(cancelled).toEqual([]);
  await app.press('id:card-stop-online-@moga/callouts');
  await app.waitUntil(() => cancelled.length > 0, { timeout: 12000 });
  expect(cancelled).toEqual(['d-callouts']);
  await app.clock!.fastForward(60000);
  await clock.runFor(500);
  await app.waitUntil(() => !app.texts().some((t) => t.includes('第 3 次')), { timeout: 12000 });

  await app.waitFor('id:online-import-@moga/callouts');

  // tried again it comes in; dismissed it would offer 导入 again
  await app.press('id:card-retry-item-lut-film');
  await app.waitUntil(() => imports.filter((x) => x.startsWith('@moga/film')).length === 2, { timeout: 12000 });
  await said('试了 6 次');
  await app.press('id:card-dismiss-item-lut-film');
  await app.waitFor('id:item-import-lut-film');
  await app.clock!.runFor(500);
  filmWorks = true;
  await app.press('id:item-import-lut-film');
  await app.waitUntil(() => imports.filter((x) => x.startsWith('@moga/film')).length === 3, { timeout: 3000 });
  await clock.runFor(500);
  await app.waitFor('id:item-imported-lut-film', { timeout: 15000 });
  await app.clock!.fastForward(180000);
  await clock.runFor(500);
  await app.waitFor('id:item-imported-lut-warm', { timeout: 15000 });
  expect(imports).not.toContain('@moga/looks lut:cool');
}, 120000);

test('a stop can lose to a write or a failure, and the next item starts once', async () => {
  const imports: string[] = [];
  const cancelled: string[] = [];
  const app = await open('./market-import-entry.tsx', {
    clock: {},
    locale: 'zh-CN',
    platform: 'macos',
    width: 720,
    height: 420,
    network: {
      ['POST ' + ops + 'downloads']: ({ body }: StubRequest) => {
        const { cancel } = JSON.parse(body || '{}') as { cancel?: string };
        if (cancel) cancelled.push(cancel);
        const d = {
          id: 'd-' + imports.length,
          url: 'hub:@moga/looks',
          status: cancel ? 'cancelled' : 'queued',
          received: 1024,
          total: 4096,
          attempt: 1,
          rate: 0,
          resumedFrom: 0,
        };
        return { body: { ok: true, result: cancel ? d : [d] } };
      },
      ['POST ' + ops + 'hub_import']: ({ body }: StubRequest) => {
        imports.push(JSON.parse(body!).items[0]);
        if (imports.length === 2) return { delay: 60000, status: 400, body: GAVE_UP };
        return { delay: imports.length === 1 ? 60000 : 100, body: { ok: true, result: {} } };
      },
    },
  });
  await app.press('id:item-import-lut-warm');
  await app.press('id:item-import-lut-cool');
  await app.press('id:card-stop-item-lut-warm');
  await app.waitUntil(() => cancelled.length > 0, { timeout: 3000 });
  expect(imports).toEqual(['lut:warm']);
  await app.clock!.fastForward(60000);
  await app.waitFor('id:item-imported-lut-warm', { timeout: 12000 });
  await app.press('id:card-stop-item-lut-cool');
  await app.waitUntil(() => cancelled.length === 2, { timeout: 3000 });
  await app.clock!.fastForward(60000);
  await app.waitFor('id:card-retry-item-lut-cool', { timeout: 12000 });
  expect(cancelled).toEqual(['d-1', 'd-2']);
  await app.press('id:card-retry-item-lut-cool');
  await app.waitFor('id:item-imported-lut-cool', { timeout: 12000 });
  expect(imports).toEqual(['lut:warm', 'lut:cool', 'lut:cool']);
}, 60000);
