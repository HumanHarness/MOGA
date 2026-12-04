// The web Studio starts (DP9): the tab's build is made and opened in Chromium, and MOGA must answer the Studio, a change
// included. A Node module the build has no browser version of breaks the page as it loads, before anything is drawn (a
// white screen: node:async_hooks in #226), and nothing else in the checks loads the page. Without nsh (CI) the packaged
// Studio is a stand-in that asks MOGA what the real one asks first; MOGA_WEB_DIST=web/dist opens a full `pnpm web:build`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-boot-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');

if (!real) {
  // the stand-in Studio: the packaged page's shape (vite.config.ts studioPage reads its nsh-start script), and a start
  // script that draws the splash's mark, then lists the compositions and makes one, as a person's first step does
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title><link rel="manifest" href="/manifest.json"></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(
    path.join(app, 'nsh-start.0123456789abcdef.js'),
    `document.body.insertAdjacentHTML('beforeend', '<div class="nsh-root"><canvas data-testid="splash-logo" width="10" height="10"></canvas></div>');
const op = async (name, input) => (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
globalThis.standIn = (async () => ({ before: await op('list_compositions', {}), made: await op('new_composition', { name: 'boot-check' }), after: await op('list_compositions', {}) }))();
`,
  );
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  await build({
    configFile: path.join(repo, 'web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
  });
}

const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the web Studio starts: MOGA runs in the tab, the Studio takes over, and a change goes through', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  try {
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true && !!document.querySelector('.nsh-root'), null, {
      timeout: 90_000,
    });
  } catch {
    const step = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
    assert.fail(`the page never started the Studio (the loading tile says "${step}"); errors: ${errors.join(' | ') || 'none'}`);
  }
  if (!real) {
    type Answer = {
      ok: boolean;
      result?: { name: string }[];
      error?: string;
    };
    const r = (await page.evaluate(() => (globalThis as unknown as { standIn: Promise<unknown> }).standIn)) as Record<'before' | 'made' | 'after', Answer>;
    assert.ok(r.before.ok, r.before.error);
    assert.ok(r.made.ok, r.made.error);
    assert.ok(
      r.after.result?.some((c) => c.name === 'boot-check'),
      JSON.stringify(r.after),
    );
  }
  assert.deepEqual(errors, []);
});

test('a hard reload (Shift+F5) starts too: the page loaded past the service worker asks it to take over', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const started = () =>
    page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true && !!navigator.serviceWorker.controller, null, {
      timeout: 60_000,
    });
  await page.goto(base);
  await started();
  // what Shift+F5 does: the page and everything it loads bypass the cache and the service worker
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.reload', { ignoreCache: true });
  await page.waitForLoadState('load');
  try {
    await started();
  } catch {
    const step = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
    assert.fail(`after a hard reload the page never started the Studio (the loading tile says "${step}")`);
  }
});

test("the phone app's engine page starts MOGA and answers what the app asks, in the app's messages", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // the app's side of NSH's web view: what the page sends with window.nsh.postMessage, and messages it receives
  await page.addInitScript(() => {
    const heard: Record<string, unknown>[] = [];
    Object.assign(globalThis, {
      heard,
      nsh: {
        postMessage: (s: string) => heard.push(JSON.parse(s) as Record<string, unknown>),
      },
    });
  });
  await page.goto(new URL('engine.html', base).href);
  type Heard = {
    heard: {
      ready?: true;
      failed?: string;
      id?: number;
      head?: [number];
      chunk?: string;
      end?: true;
    }[];
  };
  await page.waitForFunction(() => (globalThis as unknown as Heard).heard.some((m) => m.ready || m.failed), null, { timeout: 90_000 });
  const answer = (id: number, op: string, input: object) =>
    page.evaluate(
      async ({ id, op, input }) => {
        const { heard } = globalThis as unknown as Heard;
        postMessage(
          JSON.stringify({
            id,
            method: 'POST',
            url: '/api/ops/' + op,
            headers: { 'content-type': 'application/json' },
            body: btoa(JSON.stringify(input)),
          }),
          '*',
        );
        while (!heard.some((m) => m.id === id && m.end)) await new Promise((r) => setTimeout(r, 20));
        const mine = heard.filter((m) => m.id === id);
        const bytes = Uint8Array.from(mine.flatMap((m) => (m.chunk ? [...atob(m.chunk)].map((c) => c.charCodeAt(0)) : [])));
        return {
          status: mine.find((m) => m.head)?.head?.[0],
          body: JSON.parse(new TextDecoder().decode(bytes)) as {
            ok: boolean;
            result?: { name: string }[];
          },
        };
      },
      { id, op, input },
    );
  const failed = await page.evaluate(() => (globalThis as unknown as Heard).heard.find((m) => m.failed)?.failed);
  assert.equal(failed, undefined);
  const made = await answer(1, 'new_composition', { name: 'phone-check' });
  assert.equal(made.status, 200);
  assert.ok(made.body.ok, JSON.stringify(made.body));
  const list = await answer(2, 'list_compositions', {});
  assert.ok(
    list.body.result?.some((c) => c.name === 'phone-check'),
    JSON.stringify(list.body),
  );
  // a still is drawn by a stage frame in the page, which answers the page though NSH's bridge is in every frame here,
  // as in an Android web view (the init script above runs in each frame)
  const still = await answer(3, 'still', { composition: 'phone-check', t: [0] });
  assert.ok(still.body.ok, JSON.stringify(still.body));
  assert.deepEqual(errors, []);
});

test("the phone app's stage, a web view of its own, reaches MOGA on the engine page through the service worker", { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const engine = await context.newPage();
  await engine.addInitScript(() => {
    const heard: Record<string, unknown>[] = [];
    Object.assign(globalThis, {
      heard,
      nsh: {
        postMessage: (s: string) => heard.push(JSON.parse(s) as Record<string, unknown>),
      },
    });
  });
  await engine.goto(new URL('engine.html', base).href);
  type Heard = {
    heard: { ready?: true; id?: number; chunk?: string; end?: true }[];
  };
  await engine.waitForFunction(() => (globalThis as unknown as Heard).heard.some((m) => m.ready), null, { timeout: 90_000 });
  const projects = await engine.evaluate(async () => {
    const { heard } = globalThis as unknown as Heard;
    postMessage(
      JSON.stringify({
        id: 1,
        method: 'POST',
        url: '/api/ops/list_projects',
        headers: { 'content-type': 'application/json' },
        body: btoa('{}'),
      }),
      '*',
    );
    while (!heard.some((m) => m.id === 1 && m.end)) await new Promise((r) => setTimeout(r, 20));
    const bytes = Uint8Array.from(heard.flatMap((m) => (m.id === 1 && m.chunk ? [...atob(m.chunk)].map((c) => c.charCodeAt(0)) : [])));
    return (
      JSON.parse(new TextDecoder().decode(bytes)) as {
        result: { id: string }[];
      }
    ).result;
  });
  // the stage opened as the app opens it: a top-level page at the project's stage address, beside the engine page
  const stage = await context.newPage();
  await stage.goto(new URL(`p/${projects[0]!.id}/runtime/stage.html`, base).href);
  const answer = await stage.evaluate(async () => {
    const r = await fetch('../api/stage?composition=missing');
    return { status: r.status, text: await r.text() };
  });
  // MOGA answered (a composition that is not there), not the worker saying no page runs it (503)
  assert.equal(answer.status, 404, answer.text);
  assert.match(answer.text, /not found/);
  await context.close();
});

test('Safari before 26 (no createWritable): the tab starts, and the project is in OPFS after a reload', { timeout: 120_000 }, async () => {
  // iOS 18 Safari has OPFS's getFileHandle but not FileSystemFileHandle.createWritable ("createWritable is not a
  // function" stopped the start); writes go to a worker with a sync access handle instead (web/src/opfs-writer.ts)
  const context = await browser.newContext();
  await context.addInitScript(() => {
    delete (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable;
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const started = async () => {
    try {
      await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    } catch {
      const step = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
      assert.fail(`the page never started (the loading tile says "${step}"); errors: ${errors.join(' | ') || 'none'}`);
    }
  };
  await page.goto(base);
  await started();
  const files = () =>
    page.evaluate(async () => {
      const names: string[] = [];
      const walk = async (d: FileSystemDirectoryHandle, at: string): Promise<void> => {
        for await (const [n, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>)
          if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`);
          else names.push(`${at}${n}`);
      };
      await walk(await navigator.storage.getDirectory(), '');
      return names;
    });
  const written = await files();
  assert.ok(
    written.some((n) => n.startsWith('moga/project/')),
    `nothing of the project reached OPFS: ${written.join(', ')}`,
  );
  await page.reload();
  await started();
  assert.deepEqual(errors, []);
  await context.close();
});

test("a right click shows no browser menu on the Studio's page or the stage, but keeps it in a field and on a selection", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true && !!document.querySelector('.nsh-root'), null, {
    timeout: 90_000,
  });
  /** Right-clicks the middle of `selector` and says whether the browser would have shown its menu. */
  const browserMenu = async (p: typeof page, selector: string) => {
    await p.evaluate(() => {
      const w = globalThis as unknown as { menuShown?: boolean[] };
      w.menuShown = [];
      // registered after the page's own listeners on the window, so it hears what they decided
      addEventListener('contextmenu', (e) => w.menuShown!.push(!e.defaultPrevented), { once: true });
    });
    await p.locator(selector).click({ button: 'right' });
    return p.evaluate(() => (globalThis as unknown as { menuShown: boolean[] }).menuShown[0]);
  };
  await page.evaluate(() => {
    const root = document.querySelector('.nsh-root')!;
    root.insertAdjacentHTML(
      'beforeend',
      '<div id="blank" style="width:200px;height:40px"></div><input id="field" /><textarea id="area"></textarea>' +
        '<p id="words" style="user-select:text;display:inline-block">some words to copy</p><div id="own" style="width:200px;height:40px"></div>',
    );
    // a view with a menu of its own, as NSH's onContextMenu takes the event on its root
    root.addEventListener('contextmenu', (e) => (e.target as HTMLElement).id === 'own' && e.preventDefault());
  });
  assert.equal(await browserMenu(page, '#blank'), false, 'an empty place');
  assert.equal(await browserMenu(page, 'body'), false, 'the page itself');
  assert.equal(await browserMenu(page, '#field'), true, 'an input');
  assert.equal(await browserMenu(page, '#area'), true, 'a textarea');
  assert.equal(await browserMenu(page, '#own'), false, "a view's own menu");
  assert.equal(await browserMenu(page, '#words'), false, 'text not selected');
  await page.evaluate(() => getSelection()!.selectAllChildren(document.getElementById('words')!));
  assert.equal(await browserMenu(page, '#words'), true, 'selected text');

  const stage = await browser.newPage();
  await stage.goto(new URL('stage.html', base).href);
  await stage.waitForLoadState('load');
  assert.equal(await browserMenu(stage, 'body'), false, 'the stage');
});
