// Search's index in the web version is only a cache (web/src/search-db.ts, #2437): losing it costs time, never the
// answer. In Chromium, through the store as the engine worker has it (test/web-search-db/): many projects over many
// visits keep finding their lines while the pool keeps only the indexes used last; a write that fills the storage, and
// an index file damaged between visits, each still find the right lines, and the index is built again after; an index an earlier
// version left is removed, and the new one is built in its place at once. A page that is left lets the files go at once, and while a
// tab that hears nobody keeps them, only the first search waits for it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer } from 'vite';
import type { BrowserContext, Page } from 'playwright';
import { launchChromium } from './web-chromium.ts';

type Doc = { key: string; fields: string[] };

const repo = path.resolve(import.meta.dirname, '..');
const server = await createServer({
  configFile: false,
  root: repo,
  logLevel: 'error',
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'], entries: ['test/web-search-db/index.html'] },
  server: { port: 0, host: '127.0.0.1' },
});
await server.listen();
const url = `${server.resolvedUrls!.local[0]!}test/web-search-db/index.html`;
const browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
});

/** A visit: a page of the context, and what its index said went wrong. */
async function visit(context: BrowserContext) {
  const page = await context.newPage();
  const warned: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && m.text().startsWith('search index') && warned.push(m.text()));
  await page.goto(url);
  await page.waitForFunction(() => (globalThis as { searchReady?: boolean }).searchReady === true);
  return { page, warned };
}
const search = (page: Page, scope: string, docs: Doc[], word: string) =>
  page.evaluate(
    ([scope, docs, word]) => (globalThis as unknown as { search: (s: string, d: Doc[], w: string[][]) => Promise<string[]> }).search(scope, docs, [[word]]),
    [scope, docs, word] as const,
  );
/** The files the pool holds in browser storage (its capacity: one file a slot). */
const files = (page: Page) =>
  page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('.moga-search');
    const names: string[] = [];
    for await (const [name] of (await dir.getDirectoryHandle('.opaque')) as unknown as AsyncIterable<[string]>) names.push(name);
    return names.length;
  });

/** The scopes' files in the pool, by the name it writes at the start of each: read while no tab has them open. */
const indexes = (page: Page) =>
  page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('.moga-search')).getDirectoryHandle('.opaque');
    const names: string[] = [];
    for await (const [, handle] of dir as unknown as AsyncIterable<[string, FileSystemFileHandle]>) {
      const name = (await (await handle.getFile()).slice(0, 512).text()).split('\0')[0]!;
      if (/^\/index-.*\.sqlite3$/.test(name)) names.push(name);
    }
    return names;
  });

/** A project's lines: one says the project's own word, the rest are alike in every project. */
const lines = (n: number, own: string): Doc[] => [
  { key: 'own', fields: [`第${n}个工程：${own}`] },
  { key: 'boil', fields: ['先把水烧开'] },
  { key: 'heat', fields: ['水温到九十二度'] },
];

test('many projects over many visits each find their lines, and the pool keeps only the indexes used last', { timeout: 240_000 }, async () => {
  const context = await browser.newContext();
  const counts: number[] = [];
  for (let v = 0; v < 4; v++) {
    const { page, warned } = await visit(context);
    // eight projects a visit, two scopes each (its things and its inbox), as the engine searches them
    for (let p = v * 8; p < v * 8 + 8; p++)
      for (const scope of [`/p${p}`, `/p${p}#inbox`]) {
        assert.deepEqual(await search(page, scope, lines(p, `关键词${p}号`), `关键词${p}号`), ['own'], `visit ${v}, ${scope}`);
        assert.deepEqual(await search(page, scope, lines(p, `关键词${p}号`), '九十二度'), ['heat'], `visit ${v}, ${scope}`);
      }
    // a project of the first visit, its index long since given up, is built again and found
    assert.deepEqual(await search(page, '/p0', lines(0, '关键词0号'), '关键词0号'), ['own']);
    assert.deepEqual(warned, [], `visit ${v}`);
    counts.push(await files(page));
    await page.close();
  }
  // 64 scopes searched, the pool's files grew no further after the first visits
  assert.ok(counts.at(-1)! <= counts[1]! + 2, `the pool's files by visit: ${counts.join(', ')}`);
  await context.close();
});

test('a write that fills the storage still finds the right lines, and later searches too', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const { page, warned } = await visit(context);
  assert.deepEqual(await search(page, '/small', lines(1, '小工程'), '小工程'), ['own']);
  // the origin may keep no more than it keeps now: the next index written fills it
  const cdp = await context.newCDPSession(page);
  const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: usage + 4096 });
  const big: Doc[] = Array.from({ length: 3000 }, (_, k) => ({ key: `l${k}`, fields: [`第${k}行：${'很长的一句台词'.repeat(8)}`] }));
  big.push({ key: 'needle', fields: ['只有这一行说了咖啡豆'] });
  assert.deepEqual(await search(page, '/big', big, '咖啡豆'), ['needle']);
  assert.ok(warned.length > 0, 'the full storage is said');
  // later searches of that project and of the one before still find their lines
  big.push({ key: 'more', fields: ['又说了一次咖啡豆'] });
  assert.deepEqual(await search(page, '/big', big, '咖啡豆'), ['more', 'needle']);
  assert.deepEqual(await search(page, '/small', lines(1, '小工程'), '九十二度'), ['heat']);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin });
  await context.close();
});

test('an index file damaged between visits still finds the right lines, and is built again', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const first = await visit(context);
  assert.deepEqual(await search(first.page, '/p', lines(1, '损坏'), '损坏'), ['own']);
  await first.page.close();
  // every file of the pool written over past its header (the pool's 4096 bytes), where SQLite's own header is
  const { page, warned } = await visit(context);
  await page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('.moga-search')).getDirectoryHandle('.opaque');
    for await (const [, handle] of dir as unknown as AsyncIterable<[string, FileSystemFileHandle]>) {
      if ((await handle.getFile()).size <= 4096) continue;
      const w = await handle.createWritable({ keepExistingData: true });
      await w.write({ type: 'write', position: 4096, data: new Uint8Array(4096).fill(0x5a) });
      await w.close();
    }
  });
  assert.deepEqual(await search(page, '/p', lines(1, '损坏'), '损坏'), ['own']);
  assert.ok(warned.length > 0, 'the damaged file is said');
  assert.deepEqual(await search(page, '/p', lines(1, '损坏'), '九十二度'), ['heat']);
  await page.close();
  // the next visit builds the index again and finds the lines from it, with nothing to say
  const again = await visit(context);
  assert.deepEqual(await search(again.page, '/p', lines(1, '损坏'), '损坏'), ['own']);
  assert.deepEqual(await search(again.page, '/p', lines(1, '损坏'), '九十二度'), ['heat']);
  assert.deepEqual(again.warned, []);
  await context.close();
});

test('an index an earlier version left is removed, and the first visit after an update keeps the new one', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const first = await visit(context);
  // the name version 2 gave the file of the scope /p
  const old = '/index-5fd1fd6a-2.sqlite3';
  await first.page.evaluate((f) => (globalThis as unknown as { writeOld: (f: string) => Promise<void> }).writeOld(f), old);
  assert.deepEqual(await indexes(first.page), [old]);
  assert.deepEqual(await search(first.page, '/p', lines(1, '更新'), '更新'), ['own']);
  assert.deepEqual(first.warned, []);
  await first.page.close();
  const { page } = await visit(context);
  const now = await indexes(page);
  assert.equal(now.length, 1, now.join(', '));
  assert.notEqual(now[0], old);
  await context.close();
});

/** Holds the files from the other tabs, hearing none of them, until its `go()`. */
const keep = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>(
        (held) => void navigator.locks.request('moga-search-index', () => new Promise<void>((go) => (Object.assign(globalThis, { go }), held()))),
      ),
  );

test('tabs that search at once each have the files as soon as the search before ends', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const tabs = [(await visit(context)).page, (await visit(context)).page];
  for (const tab of tabs) assert.deepEqual(await search(tab, '/p', lines(1, '同时'), '同时'), ['own']);
  // the files kept from both until both ask for them, so that each says so before either has them
  const keeper = (await visit(context)).page;
  await keep(keeper);
  const both = tabs.map((tab) => search(tab, '/p', lines(1, '同时'), '九十二度'));
  await keeper.waitForFunction(async () => (await navigator.locks.query()).pending!.filter((l) => l.name === 'moga-search-index').length === 2);
  const from = Date.now();
  await keeper.evaluate(() => (globalThis as unknown as { go: () => void }).go());
  assert.deepEqual(await Promise.all(both), [['heat'], ['heat']]);
  const took = Date.now() - from;
  // a tab lets the files go by itself three seconds after its last search (web/src/search-db.ts IDLE)
  assert.ok(took < 3000, `one tab waited until the other had been idle: ${took} ms`);
  await context.close();
});

/** What the browser says of the index's lock: how many hold it, and how many ask for it. */
const lock = (page: Page) =>
  page.evaluate(async () => {
    const { held, pending } = await navigator.locks.query();
    const mine = (l: LockInfo[] | undefined) => (l ?? []).filter((x) => x.name === 'moga-search-index').length;
    return [mine(held), mine(pending)];
  });

// #2873
test('a page that is left lets the files go at once, and has them again when the person comes back', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const { page, warned } = await visit(context);
  const leave = () => page.evaluate(() => (globalThis as unknown as { leave: () => void }).leave());
  const free = async () => {
    const from = Date.now();
    while (String(await lock(page)) !== '0,0') await page.waitForTimeout(20);
    return Date.now() - from;
  };
  assert.deepEqual(await search(page, '/p', lines(1, '离开'), '离开'), ['own']);
  assert.deepEqual(await lock(page), [1, 0]);
  await leave();
  // by itself it lets them go three seconds after its last search (web/src/search-db.ts IDLE)
  assert.ok((await free()) < 1500);
  assert.deepEqual(await search(page, '/p', lines(1, '离开'), '九十二度'), ['heat']);
  await leave();
  await free();
  // left while it still asks for them: the request goes too, or the lock would be granted to a page that is stopped
  const other = (await visit(context)).page;
  await keep(other);
  const waiting = search(page, '/p', lines(1, '离开'), '离开');
  await other.waitForFunction(async () => (await navigator.locks.query()).pending!.some((l) => l.name === 'moga-search-index'));
  await leave();
  assert.deepEqual(await waiting, ['own']);
  assert.deepEqual(await lock(other), [1, 0]);
  assert.deepEqual(warned, []);
  await context.close();
});

test('while a tab that hears nobody keeps the files, only the first search waits for it', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const { page, warned } = await visit(context);
  const other = (await visit(context)).page;
  await keep(other);
  const timed = async (word: string) => {
    const from = Date.now();
    assert.deepEqual(await search(page, '/p', lines(1, '一直占着'), word), word === '九十二度' ? ['heat'] : ['own']);
    return Date.now() - from;
  };
  const first = await timed('一直占着');
  const later = [await timed('九十二度'), await timed('一直占着')];
  assert.ok(Math.max(...later) < first / 4, `the first waited ${first} ms, the later ones ${later.join(', ')} ms`);
  // once it lets them go, the tab searches the files again
  await other.evaluate(() => (globalThis as unknown as { go: () => void }).go());
  await page.waitForFunction(async () => !(await navigator.locks.query()).held!.some((l) => l.name === 'moga-search-index'));
  await timed('九十二度');
  assert.deepEqual(await lock(page), [1, 0]);
  assert.deepEqual(warned, []);
  await context.close();
});
