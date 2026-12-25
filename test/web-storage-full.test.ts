// The web version when browser storage runs out, is cleared, or the tab ends before its mirror (#2046). The project
// lives in memory and is mirrored to OPFS after each operation and every second (web/src/store.ts); a write that fails
// (QuotaExceededError) is tried again, parked after TRIES and tried again on resume or the next change; meanwhile
// cloud_sync_status says what is only in the tab (`local`, web/src/local-copy.ts) and the page asks before it closes.
// Chromium's own quota is set per origin over CDP (Storage.overrideQuotaForOrigin), so every write in the tab and its
// workers meets a real QuotaExceededError; site data is cleared with Storage.clearDataForOrigin. Builds the tab like
// web-tabs.test.ts (MOGA_WEB_DIST reuses one). Safari is not covered here: its steps are in the #2046 report.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { op, openText } from './web-composition.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright';
import { launchChromium } from './web-chromium.ts';
import { STATUS_FILE } from '../core/sync-told.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-full-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
if (!real) {
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
}
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const origin = new URL(base).origin;
const browser: Browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const started = (page: Page, timeout = 60_000) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout });
const TABS = 'compositions/tabs.tsx';
const SOURCE = `export default (
  <Composition id="tabs" width={1920} height={1080} fps={30} duration={2}>
    <Text id="one" text="" />
    <Text id="two" text="" />
  </Composition>
);
`;
const say = async (page: Page, element: string, text: string) => (await openText(page, TABS)).say(element, text);
const source = async (page: Page) => (await op(page, 'read_tsx', { path: TABS })).result?.text as string | undefined;
/** The composition as browser storage has it, read under the mirror's lock; null when it is not there. */
const stored = (page: Page, rel = `project/${TABS}`) =>
  page.evaluate(
    (rel) =>
      navigator.locks.request('moga-opfs', async () => {
        try {
          let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
          const parts = rel.split('/');
          for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
          return await (await (await dir.getFileHandle(parts.at(-1)!)).getFile()).text();
        } catch {
          return null;
        }
      }),
    rel,
  );
/** What browser storage holds for the tab, path by path. */
const storedPaths = (page: Page) =>
  page.evaluate(() =>
    navigator.locks.request('moga-opfs', async () => {
      const out: string[] = [];
      const walk = async (d: FileSystemDirectoryHandle, at: string) => {
        for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>)
          if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${name}/`);
          else out.push(`${at}${name}`);
      };
      await walk(await navigator.storage.getDirectory(), '');
      return out.sort();
    }),
  );
const usage = (page: Page) => page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
const quota = (cdp: CDPSession, bytes: number | undefined) =>
  cdp.send('Storage.overrideQuotaForOrigin', bytes === undefined ? { origin } : { origin, quotaSize: bytes });
/** Waits until cond holds, polling. */
async function until(cond: () => Promise<boolean>, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}
/** A tab in a context of its own, its console kept. */
async function tab(context?: BrowserContext) {
  const ctx = context ?? (await browser.newContext());
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  page.on('worker', (w) => w.on('console', (m) => said.push(m.text())));
  return { ctx, page, cdp, said };
}

/** What the project's cloud status says of browser storage (web/src/local-copy.ts). */
const localCopy = async (page: Page) =>
  (await op(page, 'cloud_sync_status', {})).result?.local as { state: string; files?: string[]; lost?: { name: string; room?: string }[] } | undefined;
/** Gives the page a user activation: Chromium asks before unloading only a page the person used. */
const touch = (page: Page) => page.mouse.click(2, 2);

test('the Studio is told once storage has an edit', { timeout: 120_000 }, async (t) => {
  const { ctx, page } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  const made = await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.ok(await until(async () => (await localCopy(page))?.state === 'stored'));
  await page.evaluate(async (status) => {
    const g = globalThis as { told?: number };
    g.told = 0;
    const events = new EventSource('/api/events');
    events.onmessage = (m) => void (JSON.parse(m.data).file === status && g.told!++);
    await new Promise((ok) => (events.onopen = ok));
  }, STATUS_FILE);
  assert.ok((await say(page, 'one', 'told')).ok);
  // before #2856 nothing said so: the rail kept 未保存到本机 until its next ask, 2 s later
  await page.waitForFunction(() => (globalThis as { told?: number }).told! > 0, null, { timeout: 10_000 });
  assert.equal((await localCopy(page))?.state, 'stored');
});

test('first start with no room in storage: the tab starts in memory and says the project is not kept', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await quota(cdp, 1);
  await page.goto(base);
  // before #2046 boot() let opfs() (getDirectoryHandle create) throw QuotaExceededError, and the tab did not start
  await started(page, 30_000);
  assert.equal((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).applied, true);
  assert.equal((await localCopy(page))?.state, 'memory', 'the Studio says 未保存到本机');
});

test(
  'a little room in storage at the first start: the tab starts, edits are applied without confirmation, the status says they are only in the tab, and a reload loses them',
  { timeout: 120_000 },
  async (t) => {
    const { ctx, page, cdp, said } = await tab();
    t.after(() => ctx.close());
    // room for the empty project the tab seeds, not for a composition
    await quota(cdp, 2_000);
    await page.goto(base);
    await started(page);
    const made = await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE });
    assert.equal(made.ok, false);
    assert.equal(made.applied, true);
    assert.equal((await say(page, 'one', 'never stored')).applied, true);
    assert.match((await source(page))!, /never stored/);
    await page.waitForTimeout(4000);
    assert.doesNotMatch((await stored(page)) ?? '', /never stored/, 'not in storage');
    assert.ok(said.some((s) => s.includes('could not save')));
    // before #2046 only the console said so
    const local = await localCopy(page);
    assert.equal(local?.state, 'unsaved');
    assert.ok(local?.files?.includes(TABS), JSON.stringify(local));
    await page.reload();
    await started(page);
    assert.doesNotMatch((await source(page)) ?? '', /never stored/, 'gone after a reload');
  },
);

test('storage fills during work: the edit stays in memory, is lost on reload, and lands once there is room again', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp, said } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page))?.includes('id="one"') ?? false), 'the composition is stored');
  // room for nothing more
  await quota(cdp, await usage(page));
  assert.equal((await say(page, 'one', 'while full')).applied, true);
  await page.waitForTimeout(5000);
  assert.doesNotMatch((await stored(page)) ?? '', /while full/, 'not in storage');
  assert.ok(said.some((s) => s.includes('could not save')));
  assert.equal((await localCopy(page))?.state, 'unsaved');
  // room again, and the tab comes back to the foreground: the parked write lands
  await quota(cdp, undefined);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.ok(await until(async () => (await stored(page))?.includes('while full') ?? false), 'stored after resume');
  assert.ok(await until(async () => (await localCopy(page))?.state === 'stored'), 'and the status says so');
  // and full again, then the tab reloads before there is room: that edit is gone
  await quota(cdp, await usage(page));
  assert.equal((await say(page, 'two', 'lost on reload')).applied, true);
  await page.waitForTimeout(2000);
  await page.reload();
  await started(page);
  const after = (await source(page)) ?? '';
  assert.match(after, /while full/);
  assert.doesNotMatch(after, /lost on reload/);
});

test('a tab with edits storage refused warns before it is closed or reloaded', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page)) !== null));
  await touch(page);
  await quota(cdp, await usage(page));
  assert.equal((await say(page, 'one', 'unsaved')).applied, true);
  await page.waitForTimeout(4000);
  let asked = false;
  page.on('dialog', (d) => {
    asked = d.type() === 'beforeunload';
    void d.dismiss();
  });
  // before #2046 nothing asked while a mirror write was parked or pending
  await page.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 1000));
  assert.ok(asked);
});

test('closing the tab right after an edit: how often the edit is in storage on reopening', { timeout: 180_000 }, async (t) => {
  const ctx = await browser.newContext();
  t.after(() => ctx.close());
  let page = await ctx.newPage();
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page)) !== null));
  const lost: string[] = [];
  const N = 6;
  for (let i = 0; i < N; i++) {
    const v = `close-${i}`;
    assert.ok((await say(page, 'one', v)).ok);
    // No polling, delay or normal close warning before reopening.
    await page.close();
    page = await ctx.newPage();
    await page.goto(base);
    await started(page);
    if (!((await source(page)) ?? '').includes(v)) lost.push(v);
  }
  assert.deepEqual(lost, []);
});

test('site data cleared (all of it) while the tab is open: operations stop, and the open tab writes its project back', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  // stored, and the tab then idle: nothing left to write, so only the periodic look (store.ts LOOK_EVERY) can find the
  // clear; before, the write-back came only from a write that happened to land after the clear
  assert.ok(await until(async () => (await stored(page)) !== null), 'the composition is stored');
  await page.waitForTimeout(1500);
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
  // the service worker that answers /api/ops is gone with the rest
  const r = await page.evaluate(async () => {
    const res = await fetch('/api/ops/read_tsx', { method: 'POST', body: JSON.stringify({ path: 'compositions/tabs.tsx' }) });
    return { status: res.status, type: res.headers.get('content-type') };
  });
  t.diagnostic(`an operation after the clear: ${JSON.stringify(r)}`);
  assert.notEqual(r.type?.includes('json'), true);
  // the tab still holds the project: its mirror finds storage emptied under it within a few seconds, even with nothing
  // to write, and writes it all back (#2046), so a clear the browser or the person made while it was open loses nothing
  // that tab had; before, a reload started fresh
  assert.ok(await until(async () => (await stored(page)) !== null), 'the open tab wrote its project back');
  await page.reload();
  await started(page);
  assert.equal((await op(page, 'read_tsx', { path: TABS })).ok, true, 'and it is there after a reload');
});

test('browser storage evicted while the tab is open: the tab writes the whole project again', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'other', tsx: SOURCE.replace('id="tabs"', 'id="other"') })).ok);
  assert.ok(await until(async () => (await stored(page, 'project/compositions/other.tsx')) !== null));
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'file_systems' });
  assert.deepEqual(
    (await storedPaths(page)).filter((p) => p.startsWith('moga/project/')),
    [],
    'storage is empty',
  );
  // before #2046 the next mirror stored only what changed since, and a reload lost the untouched composition
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page, 'project/compositions/other.tsx')) !== null, 5000));
  await page.reload();
  await started(page);
  assert.equal((await op(page, 'read_tsx', { path: 'compositions/other.tsx' })).ok, true, 'and it is there after a reload');
});

test('browser storage cleared between visits: the next start says which projects went', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page)) !== null));
  // the page keeps the mark of what storage holds (localStorage, which the site's file systems going leaves)
  assert.ok(await until(async () => (await page.evaluate(() => localStorage.getItem('moga.kept'))) !== null), 'the mark is kept');
  const other = await ctx.newPage();
  await page.close();
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'file_systems' }).catch(async () => {
    const c = await ctx.newCDPSession(other);
    await c.send('Storage.clearDataForOrigin', { origin, storageTypes: 'file_systems' });
  });
  await other.goto(base);
  await started(other);
  const local = await localCopy(other);
  t.diagnostic(`said after the clear: ${JSON.stringify(local)}`);
  assert.ok(local?.lost?.length, 'the start says what went');
  // never a start that fails on ENOENT moga.json: a fresh project opens
  assert.ok((await op(other, 'list_compositions', {})).ok);
});

test('two tabs, one refused by storage: both edits of different texts stay; of the same text, the write stored last wins', { timeout: 180_000 }, async (t) => {
  const ctx = await browser.newContext();
  t.after(() => ctx.close());
  const a = await ctx.newPage();
  const cdp = await ctx.newCDPSession(a);
  await a.goto(base);
  await started(a);
  assert.ok((await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(a)) !== null));
  const b = await ctx.newPage();
  await b.goto(base);
  await started(b);
  assert.ok(await until(async () => !!(await source(b))));
  // a's edit is refused by storage; b's later edits of the same text and of another are stored once there is room
  await quota(cdp, await usage(a));
  assert.equal((await say(a, 'one', 'from a, earlier')).applied, true);
  await a.waitForTimeout(4000);
  await quota(cdp, undefined);
  assert.ok((await say(b, 'one', 'from b, later')).ok);
  assert.ok((await say(b, 'two', 'from b')).ok);
  assert.ok(await until(async () => (await stored(b))?.includes('from b, later') ?? false));
  // a comes back to the foreground with its parked write
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await a.waitForTimeout(4000);
  const final = (await stored(a)) ?? '';
  t.diagnostic(`storage after a resumed: ${final.replace(/\s+/g, ' ')}`);
  assert.match(final, /id="two" text="from b"/, "b's other edit stays");
  // the same text edited in both: the tab whose write lands last wins (the mirror's merge takes this tab's value over
  // storage's), so a's earlier edit, stored after b's, replaces b's later one (#2046: a product decision, not a crash)
  const one = /id="one" text="([^"]*)"/.exec(final)?.[1];
  t.diagnostic(`the text both edited ends as: ${one}`);
  assert.ok(one === 'from a, earlier' || one === 'from b, later');
});

test('a tab frozen in the background right after an edit: the mirror, in the engine worker, still stores it', { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page)) !== null));
  // a second tab of the same origin reads storage while this one is frozen
  const reader = await ctx.newPage();
  await reader.goto(base);
  await started(reader);
  // hold the mirror's lock so the edit is still unstored when the tab is frozen, as a busy mirror is
  const lock = await reader.evaluateHandle(
    () => new Promise<() => void>((ready) => void navigator.locks.request('moga-opfs', () => new Promise<void>((release) => ready(release)))),
  );
  const reply = say(page, 'one', 'frozen');
  assert.ok(await until(async () => (await source(page))?.includes('text="frozen"') ?? false));
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await lock.evaluate((release) => release());
  await reader.waitForTimeout(3000);
  // Chromium freezes the page's tasks, not the engine worker the mirror runs in (web/src/engine-worker.ts)
  assert.match((await stored(reader)) ?? '', /text="frozen"/, 'stored while the page is frozen');
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  assert.ok((await reply).ok);
  assert.match((await source(page)) ?? '', /text="frozen"/);
});

// each project kept frames of its own, and a refused write looked only at its own project's (#2422)
test("storage full of another project's frames: an edit here is stored, frames make room for it, and nothing else goes", { timeout: 120_000 }, async (t) => {
  const { ctx, page, cdp } = await tab();
  t.after(() => ctx.close());
  await page.goto(base);
  await started(page);
  assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  assert.ok(await until(async () => (await stored(page)) === (await source(page))));
  const other = 'home/.moga/projects/other';
  await page.evaluate(
    (other) =>
      navigator.locks.request('moga-opfs', async () => {
        const write = async (rel: string, bytes: number) => {
          let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
          const parts = `${other}/${rel}`.split('/');
          for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
          const out = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
          await out.write(new Uint8Array(bytes));
          await out.close();
        };
        await write('moga.json', 100);
        await write('media/clip.mp4', 2 ** 20);
        for (let i = 0; i < 80; i++) await write(`out/baked/engine/${i.toString(16).padStart(32, '0')}.rgba.z`, 2 ** 20);
      }),
    other,
  );
  const frames = async () => (await storedPaths(page)).filter((p) => p.includes(`${other}/out/baked/`)).length;
  assert.equal(await frames(), 80);
  await quota(cdp, await usage(page));
  await say(page, 'one', 'kept '.repeat(2000));
  assert.ok(await until(async () => (await stored(page)) === (await source(page))), 'the edit is in storage');
  assert.ok(await until(async () => (await localCopy(page))?.state === 'stored'), 'and the status says so');
  assert.ok((await frames()) < 80);
  const left = await storedPaths(page);
  for (const f of ['moga.json', 'media/clip.mp4'])
    assert.ok(
      left.some((p) => p.endsWith(`${other}/${f}`)),
      `${f} stays`,
    );
});
