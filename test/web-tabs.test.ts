import type { MirrorTab as Tab } from '../web/test/mirror-api.ts';
// Two tabs of one browser on the same project (web/src/tabs.ts, docs/decisions/sync.md#atomic): each keeps the project
// in memory and mirrors it to browser storage. A tab hears the other's writes and takes them, and two edits to
// different properties of one composition made at once in the two tabs both survive a reload. Before, the second
// tab's mirror wrote its older copy over the first's edit. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { op, openText } from './web-composition.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { BrowserContext, Page, Worker } from 'playwright';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-tabs-'));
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
  await build({
    configFile: path.join(repo, 'web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
    plugins: [
      {
        name: 'mirror-test',
        buildStart() {
          this.emitFile({ type: 'chunk', id: path.join(repo, 'web/test/mirror.ts'), fileName: 'mirror-test.js' });
        },
      },
    ],
  });
}
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** The store alone in a worker of a blank tab: storage's sync handles are a worker's only. */
async function openWorker(page: Page) {
  const [worker] = await Promise.all([page.waitForEvent('worker'), page.evaluate((url) => void new Worker(url, { type: 'module' }), base + 'mirror-test.js')]);
  while (!(await worker.evaluate(() => 'makeFiles' in globalThis))) await page.waitForTimeout(50);
  return worker;
}
const started = (page: Page) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 60_000 });
// the composition both tabs edit, in TSX, with a text each tab changes
const TABS = 'compositions/tabs.tsx';
const SOURCE = `export default (
  <Composition id="tabs" width={1920} height={1080} fps={30} duration={2}>
    <Text id="heard" text="" />
    <Text id="one" text="" />
    <Text id="two" text="" />
  </Composition>
);
`;
/** A tab sets the text of one of the composition's texts. */
const say = async (page: Page, element: string, text: string) => (await openText(page, TABS)).say(element, text);
/** The composition's source as a tab has it. */
const source = async (page: Page) => (await op(page, 'read_tsx', { path: TABS })).result?.text as string | undefined;

for (const mode of ['worker', 'page'])
  test(`a successful edit survives closing the only tab immediately (${mode})`, { timeout: 90000 }, async (t) => {
    const context = await browser.newContext();
    t.after(() => context.close());
    const url = mode === 'page' ? base + '?engine=page' : base;
    const page = await context.newPage();
    await page.goto(url);
    await started(page);
    assert.equal(
      page.workers().some((w) => w.url().includes('engine-worker')),
      mode === 'worker',
    );
    const made = await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE });
    assert.ok(made.ok, made.error);
    const reply = await say(page, 'one', 'saved before close');
    // Do not give the periodic mirror another turn or run a beforeunload handler.
    await page.close({ runBeforeUnload: false });
    assert.ok(reply.ok, reply.error);
    assert.equal(context.pages().length, 0);

    const reopened = await context.newPage();
    await reopened.goto(url);
    await started(reopened);
    const disk = await reopened.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const project = await (await root.getDirectoryHandle('moga')).getDirectoryHandle('project');
      const dir = await project.getDirectoryHandle('compositions');
      return (await (await dir.getFileHandle('tabs.tsx')).getFile()).text();
    });
    assert.match(disk, /text="saved before close"/);
    assert.equal(await source(reopened), disk);
  });

test('lazy reads and edits during a mirror preserve the latest copy', { skip: !!real, timeout: 30_000 }, async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto(base);
  const result = await page.evaluate(async (url) => {
    await import(url);
    return (globalThis as unknown as { mirrorTest: () => Promise<Record<string, string | boolean>> }).mirrorTest();
  }, base + 'mirror-test.js');
  assert.deepEqual(result, {
    dirty: false,
    heard: 'from a',
    stored: 'from a',
    pending: true,
    edited: 'local',
    loaded: 'during load',
    late: 'during close',
    inside: 'during close',
    last: 'last edit',
  });
});

test('two tabs: each hears the other, and edits made at once in both survive a reload', { timeout: 180_000 }, async () => {
  const context = await browser.newContext();
  const a = await context.newPage();
  await a.goto(base);
  await started(a);
  const made = await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.ok(made.ok, made.error);
  const b = await context.newPage();
  await b.goto(base);
  await started(b);
  // b read the project from storage after a's mirror (every second)
  await a.waitForTimeout(1500);
  // b has the project in memory
  const { say: sayA } = await openText(a, TABS);
  const { text, say: sayB } = await openText(b, TABS);
  assert.ok(text);
  // a's edit reaches b without a reload
  assert.ok((await sayA('heard', 'from a')).ok, 'a writes');
  // Poll the resolved operation result. A promise itself is truthy to waitForFunction.
  async function received(check: () => Promise<boolean>, message: string) {
    const until = Date.now() + 10_000;
    while (!(await check())) {
      assert.ok(Date.now() < until, message);
      await b.waitForTimeout(100);
    }
  }
  await received(async () => !!(await source(b))?.includes('id="heard" text="from a"'), 'b heard a');
  const named = await op(a, 'snapshot', { name: 'Across tabs' });
  assert.ok(named.ok && named.result.tree[TABS]);
  await received(async () => {
    const { result } = await op(b, 'history', { snapshots: true });
    return result.some((c: { id: string; tree?: unknown }) => c.id === named.result.id && !('tree' in c));
  }, 'b received the snapshot');
  // both at once, before either mirror runs: different elements of one composition
  const [ra, rb] = await Promise.all([sayA('one', 'a'), sayB('two', 'b')]);
  assert.ok(ra.ok && rb.ok, JSON.stringify([ra, rb]));
  await a.waitForTimeout(4000);
  for (const p of [a, b]) {
    const c = (await source(p)) ?? '';
    assert.ok(c.includes('id="heard" text="from a"'), `a tab lost the earlier edit: ${c}`);
    assert.ok(c.includes('id="one" text="a"') && c.includes('id="two" text="b"'), `a tab has both edits: ${c}`);
  }
  await b.close();
  await a.reload();
  await started(a);
  const c = (await source(a)) ?? '';
  assert.ok(c.includes('id="one" text="a"') && c.includes('id="two" text="b"') && c.includes('from a'), `storage has both edits: ${c}`);
  await context.close();
});
test('two tabs say nothing to each other once both have the last edit', { timeout: 90000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const pages: Page[] = [];
  for (let i = 0; i < 2; i++) {
    const page = await context.newPage();
    await page.goto(base);
    await started(page);
    pages.push(page);
  }
  const [a, b] = pages as [Page, Page];
  await a.evaluate(() => {
    const told: string[] = [];
    new BroadcastChannel('moga-opfs').onmessage = (e: MessageEvent<{ paths: string[] }>) => told.push(e.data.paths.join());
    Object.assign(globalThis, { told });
  });
  const told = () => a.evaluate(() => (globalThis as unknown as { told: string[] }).told.splice(0));
  const first = await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.ok(first.ok, JSON.stringify(first));
  const until = Date.now() + 20_000;
  while (!(await source(b))) {
    assert.ok(Date.now() < until, 'b heard a');
    await b.waitForTimeout(100);
  }
  // each tab's mirror runs every second: what it took is told once, then nothing
  await a.waitForTimeout(4000);
  assert.ok((await told()).length, 'the edit was told');
  await a.waitForTimeout(4000);
  assert.deepEqual(await told(), []);
});

test('two tabs keep first replies, tags and translations across a reload', { timeout: 90000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const a = await context.newPage();
  await a.goto(base);
  await started(a);
  const made = await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.ok(made.ok, made.error);
  const note = await op(a, 'add_note', { composition: 'tabs', t: 1, text: 'Review' });
  assert.ok(note.ok, note.error);
  const ref = { composition: 'tabs', id: note.result.id };
  const b = await context.newPage();
  await b.goto(base);
  await started(b);
  const review = async (page: Page) => {
    const list = await op(page, 'list_notes', { composition: 'tabs' });
    assert.ok(list.ok, list.error);
    return list.result.find((n: { id: string }) => n.id === ref.id);
  };
  for (let i = 0; i < 50 && !(await review(b)); i++) await b.waitForTimeout(100);
  assert.ok(await review(b), 'both tabs have the note');
  // Hold the mirror lock until both tabs have made all three edits from the same base.
  const lock = await a.evaluateHandle(
    () =>
      new Promise<() => void>((ready) => {
        void navigator.locks.request('moga-opfs', () => new Promise<void>((release) => ready(release)));
      }),
  );
  const replies: ReturnType<typeof op>[] = [];
  try {
    for (const [page, name] of [
      [a, 'first'],
      [b, 'second'],
    ] as const) {
      replies.push(op(page, 'reply_note', { ...ref, text: name }));
      replies.push(op(page, 'tag_note', { ...ref, tag: name }));
      replies.push(op(page, 'put_strings', { lang: 'fr', strings: { [name]: name } }));
      // Replies wait for storage. Observe the three changes in memory before releasing the lock.
      await t.waitFor(
        async () => {
          const n = await review(page);
          const history = await op(page, 'history', {});
          assert.ok(
            n?.tags?.includes(name) &&
              n.thread?.some((r: { text: string }) => r.text === name) &&
              history.result.some((c: { op: string }) => c.op === 'put_strings'),
          );
        },
        { timeout: 5000 },
      );
    }
  } finally {
    await lock.evaluate((release) => release());
  }
  for (const reply of await Promise.all(replies)) assert.ok(reply.ok, reply.error);
  const both = async (p: Page) => {
    for (let i = 0; i < 50; i++) {
      const n = await review(p);
      if (n?.tags?.length === 2 && n.thread?.length === 2) break;
      await p.waitForTimeout(100);
    }
    const n = await review(p);
    assert.deepEqual(n.thread.map((r: { text: string }) => r.text).sort(), ['first', 'second']);
    assert.deepEqual(n.tags.sort(), ['first', 'second']);
  };
  await both(a);
  await both(b);
  await b.close();
  await a.reload();
  await started(a);
  await both(a);
  // A mirror after reload can replace the file between getFile() and text(). Read the
  // persisted result under the same lock as every writer so the snapshot stays valid.
  const translated = await a.evaluate(() =>
    navigator.locks.request('moga-opfs', async () => {
      const root = await navigator.storage.getDirectory();
      const moga = await root.getDirectoryHandle('moga');
      const project = await moga.getDirectoryHandle('project');
      const locales = await project.getDirectoryHandle('locales');
      const handle = await locales.getFileHandle('fr.json');
      return JSON.parse(await (await handle.getFile()).text());
    }),
  );
  assert.deepEqual(translated, { first: 'first', second: 'second' });
});

test('an older edit storage took late leaves the newer one of another tab, and stays in the history', { timeout: 90000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const open = async () => {
    const page = await context.newPage();
    await page.goto(base);
    await started(page);
    return page;
  };
  const a = await open();
  assert.ok((await op(a, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
  const b = await open();
  assert.match((await source(b))!, /id="one" text=""/);
  const worker = a.workers().find((w) => w.url().includes('engine-worker'))!;
  await worker.evaluate(() => {
    const state = { full: true };
    Object.assign(globalThis, { quota: state });
    const write = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (state.full) throw new DOMException('No space', 'QuotaExceededError');
      return write.apply(this, args);
    };
  });
  assert.equal((await say(a, 'one', 'older')).applied, true);
  await a.waitForTimeout(1500);
  assert.ok((await say(b, 'one', 'newer')).ok);
  await a.waitForTimeout(1500);
  assert.equal((await say(a, 'two', 'last')).applied, true);
  await worker.evaluate(() => {
    (globalThis as { quota?: { full: boolean } }).quota!.full = false;
  });
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const both = /id="one" text="newer"[^]*id="two" text="last"/;
  for (const page of [a, b]) {
    for (let i = 0; i < 100 && !both.test((await source(page))!); i++) await page.waitForTimeout(100);
    assert.match((await source(page))!, both);
  }
  await a.close();
  await b.reload();
  await started(b);
  assert.match((await source(b))!, both);
  const commits = (await op(b, 'history', {})).result as { id: string }[];
  const kept = await Promise.all(commits.map(async (c) => JSON.stringify((await op(b, 'history', { commit: c.id, path: TABS })).result ?? '')));
  assert.ok(
    kept.some((shown) => shown.includes('id=\\"one\\" text=\\"older\\"')),
    'the older edit can be restored',
  );
});

for (const fallback of [false, true])
  test(
    'OPFS retries a parked edit on foreground, without a second edit (' + (fallback ? 'sync handle' : 'createWritable') + ')',
    { timeout: 90000 },
    async (t) => {
      const page = await browser.newPage();
      t.after(() => page.close());
      if (fallback)
        await page.addInitScript(() => {
          delete (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable;
        });
      await page.goto(fallback ? base + '?engine=page' : base);
      await started(page);
      assert.ok((await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE })).ok);
      const worker = page.workers().find((w) => w.url().includes(fallback ? 'opfs-writer' : 'engine-worker'))!;
      assert.ok(worker);
      const stored = () =>
        page.evaluate(async () =>
          navigator.locks.request('moga-opfs', async () => {
            const root = await navigator.storage.getDirectory();
            const dir = await (await (await root.getDirectoryHandle('moga')).getDirectoryHandle('project')).getDirectoryHandle('compositions');
            return (await (await dir.getFileHandle('tabs.tsx')).getFile()).text();
          }),
        );
      assert.match(await stored(), /id="one" text=""/);
      await worker.evaluate(
        (key) => {
          const state = { full: true, failures: 0 };
          Object.assign(globalThis, { quota: state });
          const proto = FileSystemFileHandle.prototype as unknown as Record<string, (this: FileSystemFileHandle, ...args: unknown[]) => Promise<unknown>>;
          const write = proto[key]!;
          proto[key] = async function (...args) {
            if (state.full && this.name.startsWith('tabs.tsx')) {
              state.failures++;
              throw new DOMException('No space', 'QuotaExceededError');
            }
            return write.apply(this, args);
          };
        },
        fallback ? 'createSyncAccessHandle' : 'createWritable',
      );
      const refused = await say(page, 'one', 'unsaved');
      assert.equal(refused.ok, false);
      assert.equal(refused.applied, true, refused.error);
      const failures = () => worker.evaluate(() => (globalThis as { quota?: { failures: number } }).quota!.failures);
      for (let i = 0; i < 50 && (await failures()) < 3; i++) await page.waitForTimeout(100);
      assert.equal(await failures(), 3);
      assert.match((await source(page))!, /unsaved/);
      assert.doesNotMatch(await stored(), /unsaved/);
      await worker.evaluate(() => {
        (globalThis as { quota?: { full: boolean } }).quota!.full = false;
      });
      // Headless Chromium keeps tabs visible, so deliver the foreground event explicitly.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      for (let i = 0; i < 25 && !(await stored()).includes('unsaved'); i++) await page.waitForTimeout(100);
      assert.match(await stored(), /unsaved/);
      await page.reload();
      await started(page);
      assert.match((await source(page))!, /unsaved/);
    },
  );

test('OPFS never combines a new account with the previous tab’s profile', { timeout: 90000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.addInitScript(() => {
    // No request can leave this browser. This room only acknowledges the initial join.
    class Room extends EventTarget {
      onopen?: () => void;
      onmessage?: (e: { data: string }) => void;
      constructor() {
        super();
        queueMicrotask(() => this.onopen?.());
      }
      send(text: string) {
        if (JSON.parse(text).t === 'hello')
          this.onmessage?.({ data: JSON.stringify({ t: 'state', you: 'a', rev: 1, last: 0, keys: true, files: { 'moga.json': { name: 'Test' } } }) });
      }
      close() {
        this.dispatchEvent(new Event('close'));
      }
    }
    Object.assign(globalThis, { WebSocket: Room });
    const fetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.origin === location.origin) return fetch(input, init);
      if (url.pathname === '/v1/auth/token') {
        const id = JSON.parse(String(init?.body)).device_code;
        return Response.json({ token: 'fake-' + id, user: { id, name: id } });
      }
      if (url.pathname === '/v1/me') {
        const id = new Headers(init?.headers).get('authorization')?.split('fake-')[1];
        return Response.json({ id, name: id + ' refreshed' });
      }
      return new Response(null, { status: 404 });
    };
  });
  const a = await context.newPage();
  await a.goto(base + '?engine=page');
  await started(a);
  const sign = async (p: Page, id: string) => {
    const r = await op(p, 'hub_sign_in_check', { device_code: id });
    assert.equal(r.result?.user?.id, id, r.error);
  };
  const stored = () =>
    a.evaluate(() =>
      navigator.locks.request('moga-opfs', async () => {
        const root = await navigator.storage.getDirectory();
        const home = await (await root.getDirectoryHandle('moga')).getDirectoryHandle('home');
        const file = await home.getFileHandle('hub.json').catch(async () => (await home.getDirectoryHandle('.moga')).getFileHandle('hub.json'));
        return JSON.parse(await (await file.getFile()).text()).user;
      }),
    );
  await sign(a, 'first');
  assert.equal((await stored()).id, 'first');
  const b = await context.newPage();
  await b.goto(base + '?engine=page');
  await started(b);
  assert.ok((await op(a, 'live_sync', { on: true, room: 'team-room' })).ok);
  const status = async () => (await op(a, 'live_sync_status', {})).result;
  for (let i = 0; i < 50 && (await status()).state !== 'live'; i++) await a.waitForTimeout(50);
  assert.equal((await status()).state, 'live');
  const lock = await a.evaluateHandle(
    () =>
      new Promise<() => void>((ready) => {
        void navigator.locks.request('moga-opfs', () => new Promise<void>((release) => ready(release)));
      }),
  );
  try {
    await sign(b, 'second');
    assert.equal((await op(a, 'hub_me', {})).result?.user?.name, 'first refreshed');
  } finally {
    await lock.evaluate((release) => release());
  }
  assert.deepEqual(await stored(), { id: 'second', name: 'second' });
  for (let i = 0; i < 20 && !(await status()).read; i++) await a.waitForTimeout(50);
  assert.ok((await status()).read, 'the new account cannot edit through the previous socket');
  assert.equal((await op(a, 'put_strings', { lang: 'en', strings: { phrase: 'wrong actor' } })).ok, false);
  await sign(b, 'first');
  for (let i = 0; i < 50 && (await status()).state !== 'live'; i++) await a.waitForTimeout(50);
  assert.equal((await status()).state, 'live');
  assert.equal((await status()).read, undefined);
});

test('OPFS full during the first launch keeps a usable project until space returns', { timeout: 90000 }, async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    const refused: Record<string, number> = ((globalThis as { refused?: object }).refused = { 'moga.json': 0, 'tabs.tsx': 0 });
    const write = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (this.name in refused && !sessionStorage.getItem('space')) {
        refused[this.name]!++;
        throw new DOMException('No space', 'QuotaExceededError');
      }
      return write.apply(this, args);
    };
  });
  /** A file refused twice: the second try saw what the first left in storage. */
  const refusedTwice = (name: string) =>
    page.waitForFunction((name) => (globalThis as unknown as { refused: Record<string, number> }).refused[name]! >= 2, name, { timeout: 20_000 });
  await page.goto(base + '?engine=page');
  await started(page);
  await refusedTwice('moga.json');
  const made = await op(page, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.equal(made.ok, false);
  assert.equal(made.applied, true);
  assert.match(made.error ?? '', /unconfirmed/i);
  // what storage refused is still whole in the tab
  await refusedTwice('tabs.tsx');
  assert.match((await source(page))!, /id="one"/);
  await page.evaluate(() => {
    sessionStorage.setItem('space', 'ok');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(
    async () =>
      navigator.locks.request('moga-opfs', async () => {
        const root = await navigator.storage.getDirectory();
        const project = await (await root.getDirectoryHandle('moga')).getDirectoryHandle('project');
        const file = await project.getFileHandle('moga.json');
        return (await file.getFile()).size > 0;
      }),
    null,
    { timeout: 10000 },
  );
  await page.reload();
  await started(page);
  assert.match((await source(page))!, /id="one"/);
});

test('two tabs add, edit, rename and delete files across repeated closes', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  async function openTab() {
    const page = await context.newPage();
    await page.goto(base);
    await page.evaluate(async (url) => {
      await import(url);
    }, base + 'mirror-test.js');
    return page;
  }
  const a = await openTab();
  assert.ok(await a.evaluate(() => (globalThis as unknown as Tab).deletionTest()));
  const b = await openTab();
  await b.evaluate(() => (globalThis as unknown as Tab).reopen([]));
  const [left, right] = await Promise.all([
    a.evaluate(() => (globalThis as unknown as Tab).exercise(7814, 'left')),
    b.evaluate(() => (globalThis as unknown as Tab).exercise(9917, 'right')),
  ]);
  await Promise.all([a.close(), b.close()]);
  const expected = { ...left, ...right };
  for (let i = 0; i < 4; i++) {
    const page = await openTab();
    assert.deepEqual(await page.evaluate((names) => (globalThis as unknown as Tab).reopen(names), Object.keys(expected)), expected);
    assert.deepEqual(
      await page.evaluate(async () => {
        const { held, pending } = await navigator.locks.query();
        return [...(held ?? []), ...(pending ?? [])].filter((lock) => lock.name === 'moga-opfs');
      }),
      [],
    );
    await page.close();
    assert.equal(context.pages().length, 0);
  }
});

test('a folder deleted and made again keeps none of its old files in storage', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  const page = await context.newPage();
  await page.goto(base);
  await page.evaluate(async (url) => {
    await import(url);
  }, base + 'mirror-test.js');
  const stored = await page.evaluate(() => (globalThis as unknown as Tab).madeAgain());
  assert.deepEqual(stored.at(-1), { 'b.txt': 'new', folder: 'new', 'file/in.txt': 'new', 'moga.json': 'new' });
  // a tab closed at any point: moga.json is there throughout, and nothing new stands beside an old file
  for (const files of stored) {
    assert.ok(files['moga.json'], JSON.stringify(files));
    if (files['b.txt']) assert.ok(!files['a.txt'] && !files['sub/deep.txt'], JSON.stringify(files));
  }
});

test('what another tab holds where a file and a folder traded places waits alone, and is stored once let go', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  const page = await context.newPage();
  await page.goto(base);
  const worker = await openWorker(page);
  const seen = await worker.evaluate(() => (globalThis as unknown as Tab).heldInTheWay());
  // the rest is stored meanwhile, also what is written after; the held ones are given up on, and said
  assert.deepEqual(seen.held, { 'before.txt': 'new', 'later.txt': 'new', file: 'old', 'folder/in.txt': 'old' });
  assert.deepEqual(seen.waiting, []);
  assert.ok(seen.unsaved);
  assert.deepEqual(seen.after, { 'before.txt': 'new', 'later.txt': 'new', 'file/in.txt': 'new', folder: 'new' });
  assert.ok(seen.saved);
});

/** Two tabs with one project open, each with the store alone in a worker. */
async function openTwo(context: BrowserContext) {
  await context.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  const tabs = [];
  for (let i = 0; i < 2; i++) {
    const page = await context.newPage();
    await page.goto(base);
    const worker = await openWorker(page);
    await worker.evaluate(() => (globalThis as unknown as Tab).openShared());
    tabs.push(worker);
  }
  return tabs as [Worker, Worker];
}
/** Both tabs, once neither has anything left to store or to hear. */
async function settledTabs(tabs: Worker[]) {
  let last = '';
  for (let i = 0; i < 50; i++) {
    const now = [];
    for (const w of tabs) now.push(await w.evaluate(() => (globalThis as unknown as Tab).sharedNow()));
    const text = JSON.stringify(now);
    if (text === last && now.every((t) => !t.unsaved)) return now;
    last = text;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error('never settled: ' + last);
}

test('a film one tab makes, and makes again, stays in storage in the other', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const [a, b] = await openTwo(context);
  for (const fill of [1, 2]) {
    await a.evaluate((fill) => (globalThis as unknown as Tab).makeShared('a.mp4', 3, fill), fill);
    const film = { 'a.mp4': `${3 << 20} of ${fill}` };
    for (const tab of await settledTabs([a, b])) assert.deepEqual(tab, { here: film, stored: film, inMemory: [], unsaved: false });
  }
});

test('a film let go for another tab is taken up again, and not written again with its folder', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const [a] = await openTwo(context);
  await a.evaluate(() => (globalThis as unknown as Tab).makeShared('a.mp4', 3, 1));
  const { wrote, now } = await a.evaluate(() => (globalThis as unknown as Tab).askedMidway('a.mp4'));
  const files = { 'a.mp4': `${3 << 20} of 1`, 'c.wav': `${1 << 20} of 9` };
  assert.deepEqual(now, { here: files, stored: files, inMemory: [], unsaved: false });
  assert.ok(!wrote.includes('a.mp4'), wrote.join());
});

test('two tabs make, write over, delete and read the same large files at once, and end with the same', { skip: !!real, timeout: 120000 }, async (t) => {
  for (const seed of [3066, 7814, 9917]) {
    const context = await browser.newContext();
    t.after(() => context.close());
    const tabs = await openTwo(context);
    const traces = await Promise.all(tabs.map((w, i) => w.evaluate((s) => (globalThis as unknown as Tab).shareFiles(s), seed + i)));
    const [a, b] = await settledTabs(tabs);
    const why = JSON.stringify({ seed, a, b, traces });
    assert.deepEqual(a!.here, a!.stored, why);
    assert.deepEqual(b, a, why);
    assert.deepEqual(a!.inMemory, [], why);
    await context.close();
  }
});

test('an edit is said to be stored though another tab’s files came in while it was made', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const [a, b] = await openTwo(context);
  const edit = a.evaluate(() => (globalThis as unknown as Tab).heardMidway());
  await b.evaluate(() => (globalThis as unknown as Tab).tellShared());
  const { saved, own } = await edit;
  assert.ok(saved);
  assert.equal(own, 'own');
});

test('a film whose folder is deleted while it waits to be put in place leaves nothing in storage', { skip: !!real, timeout: 60000 }, async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  const page = await context.newPage();
  await page.goto(base);
  const worker = await openWorker(page);
  const { how, stored } = await worker.evaluate(() => (globalThis as unknown as Tab).deletedWaiting());
  assert.match(how, /its folder was deleted/);
  assert.deepEqual(stored, ['new.txt']);
});

test('files made straight in storage are what was made, whatever is written or deleted meanwhile', { skip: !!real, timeout: 120000 }, async (t) => {
  for (const seed of [3047, 7814, 9917]) {
    const context = await browser.newContext();
    t.after(() => context.close());
    await context.route(base, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    const page = await context.newPage();
    await page.goto(base);
    const worker = await openWorker(page);
    const { seen } = await worker.evaluate((seed) => (globalThis as unknown as Tab).makeFiles(seed), seed);
    assert.deepEqual(seen, ['delete', 'deleteMidway', 'held', 'make', 'stop', 'write'], `seed ${seed}`);
    await context.close();
  }
});

test('an edit needs the identity read from the tab and cannot follow a reused path', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(base);
  await started(page);
  const create = () => op(page, 'put_composition', { name: 'tabs', tsx: SOURCE });
  assert.ok((await create()).ok);
  const original = await openText(page, TABS);
  const missing = await op(page, 'set_tsx_attr', { path: TABS, element: 'one', attr: 'text', value: '"unguarded"' });
  assert.equal(missing.code, 'tsx/identity');
  assert.equal(await source(page), original.text);
  assert.ok((await op(page, 'delete_composition', { name: 'tabs' })).ok);
  assert.ok((await create()).ok);
  const replacement = await openText(page, TABS);
  assert.equal((await original.say('one', 'stale')).code, 'timeline/changed');
  assert.equal(await source(page), replacement.text);
  assert.ok((await replacement.say('one', 'current')).ok);
  assert.match((await source(page))!, /current/);
});
