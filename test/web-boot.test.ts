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
import { verifyOfflineDeck } from './web-deck-proof.ts';
import { newComposition } from './web-new-composition.ts';
import { launchChromium } from './web-chromium.ts';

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
const browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// An open tab or installed web app offers to reload when the site serves another version (studio/features/web-update.ts):
// the page names the version it was built as, and /version.json the one the site serves, outside the service worker.
test('the page and /version.json name the same build', { timeout: 60_000 }, async () => {
  const served = (await (await fetch(new URL('version.json', base), { cache: 'no-store' })).json()) as { build: string };
  assert.match(served.build, /^[0-9a-f]{16}$/);
  const page = await browser.newPage();
  await page.goto(base);
  assert.equal(await page.locator('meta[name="moga-build"]').getAttribute('content'), served.build);
  assert.deepEqual(await page.evaluate(async () => (await fetch('/version.json', { cache: 'no-store' })).json()), served);
  await page.close();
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

test(
  "the start project's folder without its moga.json (gone while its other files stayed) starts with one again, not a start that fails on every load",
  { timeout: 120_000 },
  async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const started = () =>
      page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, {
        timeout: 60_000,
      });
    await page.goto(base);
    await started();
    // what a stored start project looked like: a file of its own left, its moga.json gone
    await page.evaluate(async () => {
      const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project');
      const w = await (await d.getFileHandle('left.txt', { create: true })).createWritable();
      await w.write('left');
      await w.close();
      await d.removeEntry('moga.json');
    });
    await page.reload();
    try {
      await started();
    } catch {
      const step = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
      assert.fail(`the page never started (the loading tile says "${step}")`);
    }
    const meta = await page.evaluate(async () => {
      const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project');
      return (await (await d.getFileHandle('moga.json')).getFile()).text();
    });
    assert.ok(JSON.parse(meta).name, meta);
    await context.close();
  },
);

test('the start project deleted from another project stays deleted: nothing writes its folder again, and the tab starts', { timeout: 120_000 }, async () => {
  // formal/opfs/OpfsMirror.tla's path: the start project's context stays after it is deleted, and a write through it
  // (a new chat) brought its folder back with no moga.json
  const context = await browser.newContext();
  const page = await context.newPage();
  const started = () => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 60_000 });
  const op = (name: string, input: object, at = '') =>
    page.evaluate(
      async ([n, i, a]) =>
        (await fetch(`${a}/api/ops/${n}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(i) })).json(),
      [name, input, at] as const,
    ) as Promise<{ ok: boolean; result: any; error?: string }>;
  const stored = () =>
    page.evaluate(async () => {
      const out: string[] = [];
      const walk = async (d: FileSystemDirectoryHandle, at: string): Promise<void> => {
        for await (const [n, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>)
          if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`);
          else out.push(`${at}${n}`);
      };
      await walk(await navigator.storage.getDirectory(), '');
      return out.filter((f) => f.startsWith('moga/project/'));
    });
  await page.goto(base);
  await started();
  const starter = (await op('list_projects', {})).result.find((p: { dir: string }) => p.dir === '/moga/project');
  const other = (await op('new_project', { name: 'Other' })).result;
  assert.ok((await op('delete_project', { id: starter.id, trash: false, close: true }, `/p/${other.id}`)).ok);
  const chat = await op('new_chat', {});
  assert.equal(chat.ok, false);
  assert.match(chat.error!, /was deleted/);
  // the mirror runs every second
  await page.waitForTimeout(2500);
  assert.deepEqual(await stored(), []);
  await page.reload();
  await started();
  await context.close();
});

test('a script that did not download, as for seconds after a deploy, is asked for again and the Studio starts', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  // the page from the new version, its boot script asked of a machine still on the old one: 404, twice
  let missed = 0;
  await context.route(/\/assets\/boot-[^/]+\.js$/, (route) => (missed < 2 ? (missed++, route.fulfill({ status: 404, body: '' })) : route.continue()));
  const said: string[] = [];
  page.on('console', (m) => said.push(m.text()));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true && !!document.querySelector('.nsh-root'), null, {
    timeout: 90_000,
  });
  assert.equal(missed, 2);
  assert.equal(said.filter((t) => t.includes('did not download, loading the page again')).length, 2, said.join('\n'));
  await context.close();
});

test('a start that fails from a link offers the start screen as well as Reload', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  // an error while the page starts, as a link that cannot open threw one on every load
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => void Promise.reject(new Error('broken'))));
  await page.goto(`${base}?open=${encodeURIComponent('https://hub.trymoga.app/v1/blobs/x')}`);
  const home = page.locator('#moga-boot-home');
  await home.waitFor({ state: 'visible', timeout: 30_000 });
  await home.click();
  await page.waitForURL((u) => u.pathname === '/' && !u.search);
  await context.close();
});

test("the phone app's engine page starts MOGA in a worker and answers what the app asks, in the app's messages", { timeout: 120_000 }, async () => {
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
  // as in the web version's tab: a large media file is then read from browser storage, not held in the web view
  assert.ok(
    page.workers().some((w) => /engine-worker/.test(w.url())),
    `workers: ${page
      .workers()
      .map((w) => w.url())
      .join(', ')}`,
  );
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
  // a file the mirror is writing that moment is beside its place (moved in once whole): wait those out
  const settled = async () => {
    for (let i = 0; ; i++) {
      const names = await files();
      if (!names.some((n) => n.endsWith('.moga-tmp')) || i >= 50) return names;
      await page.waitForTimeout(100);
    }
  };
  const written = await settled();
  assert.ok(
    written.some((n) => n.startsWith('moga/project/')),
    `nothing of the project reached OPFS: ${written.join(', ')}`,
  );
  // each file is written beside itself and moved in, so nothing is left beside it
  assert.deepEqual(
    written.filter((n) => n.endsWith('.moga-tmp')),
    [],
  );
  // a write the tab never finished (ended mid-write) is dropped at the next start, and the file it was to replace kept
  const readConfig = () =>
    page.evaluate(async () => {
      const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project');
      return (await (await d.getFileHandle('moga.json')).getFile()).text();
    });
  const before = JSON.parse(await readConfig());
  await page.evaluate(() => {
    // the page's own worker writes half a file beside moga.json, as a tab killed mid-write leaves it
    const src = `onmessage = async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('moga')).getDirectoryHandle('project'); const h = await (await d.getFileHandle('moga.json.moga-tmp', { create: true })).createSyncAccessHandle(); h.write(new TextEncoder().encode('{"na'), { at: 0 }); h.flush(); h.close(); postMessage(1); };`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    return new Promise((ok) => ((w.onmessage = ok), w.postMessage(0)));
  });
  await page.reload();
  await started();
  const after = await settled();
  assert.ok(!after.includes('moga/project/moga.json.moga-tmp'), 'the half-written file is dropped');
  assert.deepEqual(JSON.parse(await readConfig()), before);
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

test('look at several times in the tab: one grid of those frames, each with its time under it, as the desktop makes it', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  type Answer = { ok: boolean; result?: { file: string; frames: { t: number; frame: number }[] }; error?: string };
  const r = (await page.evaluate(async () => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    // a code element, whose page is of another origin: it paints red before 1 s and blue after, in the left half
    const page =
      '<canvas id="c"></canvas><script>const c = document.getElementById("c"); c.width = 960; c.height = 1080; const g = c.getContext("2d");' +
      'window.seek = (t) => { g.fillStyle = t < 1 ? "#ff0000" : "#0000ff"; g.fillRect(0, 0, 960, 1080); };</script>';
    await op('put_composition', {
      name: 'look-check',
      composition: {
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, duration: 4, background: '#ffffff' },
        elements: [{ id: 'page', type: 'code', start: 0, end: 4, props: { html: page, x: 480, y: 540, w: 960, h: 1080 } }],
      },
    });
    // a list of times sent as its JSON text, as a model sometimes writes it
    const look = await op('look', { composition: 'look-check', t: '[0.5, 2]' });
    if (!look.ok) return { look };
    // the picture as the tab wrote it (out/ is served at /files/), measured
    const blob = await (await fetch('/files/' + look.result.file.replace(/^out\//, ''))).blob();
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    // the middle of each tile's left quarter: the code element's colour at that tile's time
    const at = (x: number) => Array.from(g.getImageData(x, 90, 1, 1).data.slice(0, 3));
    return { look, type: blob.type, w: bmp.width, h: bmp.height, colors: [at(160), at(800)] };
  })) as { look: Answer; type?: string; w?: number; h?: number; colors?: number[][] };
  assert.ok(r.look.ok, r.look.error);
  assert.deepEqual(
    r.look.result!.frames.map((f) => f.t),
    [0.5, 2],
  );
  assert.match(r.look.result!.file, /\.jpg$/);
  assert.equal(r.type, 'image/jpeg');
  // 2x1 tiles of 16:9 with a band under each: wider than tall, the longer side the default 1280
  assert.equal(r.w, 1280);
  assert.ok(r.h! > 300 && r.h! < 500, `a 2x1 grid is about 1280x400, not ${r.w}x${r.h}`);
  // the code element shows in each tile as it drew that time: red at 0.5 s, blue at 2 s
  const near = (got: number[], want: number[]) => got.every((v, k) => Math.abs(v - want[k]) < 40);
  assert.ok(near(r.colors![0], [255, 0, 0]) && near(r.colors![1], [0, 0, 255]), `code element colours: ${JSON.stringify(r.colors)}`);
  assert.deepEqual(errors, []);
});

test('a model that calls look in the tab is shown the picture, as MCP shows it on the desktop', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  // a stand-in model behind the site's relay: it looks once, then answers; each request it gets is kept
  const asked: { messages: { role: string; content: unknown }[] }[] = [];
  await context.route(/\/relay\/opencode-go\//, async (route) => {
    const url = route.request().url();
    if (url.endsWith('/models')) return route.fulfill({ json: { data: [{ id: 'deepseek-v4.1-flash' }] } });
    const body = route.request().postDataJSON() as { messages: { role: string; content: unknown }[] };
    asked.push(body);
    const call = { id: 'c1', type: 'function', function: { name: 'look', arguments: JSON.stringify({ composition: 'seen', t: [0.5, 1] }) } };
    const message = asked.length === 1 ? { role: 'assistant', content: null, tool_calls: [call] } : { role: 'assistant', content: 'seen' };
    return route.fulfill({ json: { model: 'deepseek-v4.1-flash', choices: [{ message }] } });
  });
  const page = await context.newPage();
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const r = await page.evaluate(async () => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    await op('new_composition', { name: 'seen', format: '720p', duration: 2, background: '#ffffff' });
    await op('set_provider', { provider: 'opencode-go', key: 'k', model: 'deepseek-v4.1-flash' });
    const chat = await op('new_chat', { engine: 'api', composition: 'seen' });
    return op('chat_send', { chat: chat.result.id, text: 'look at it' });
  });
  assert.ok(r.ok, r.error);
  assert.equal(asked.length, 2, 'the model was asked again after its look');
  const parts = asked[1].messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; image_url?: { url: string } }[]) : []));
  assert.ok(
    parts.some((p) => p.type === 'image_url' && p.image_url!.url.startsWith('data:image/jpeg;base64,')),
    `no picture after the look: ${JSON.stringify(asked[1].messages.map((m) => m.role))}`,
  );
  await context.close();
});

test('a UAT web build routes sign-in and Hub operations to the UAT Hub and never falls back to production', { timeout: 120_000 }, async () => {
  if (real) return;
  const http = await import('node:http');
  const seen: { method: string; url: string }[] = [];
  const uatHub = http.createServer((req, res) => {
    seen.push({ method: req.method ?? 'GET', url: req.url ?? '/' });
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'authorization, content-type, x-moga-as, x-moga-project, x-moga-space');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.url === '/v1/auth/device' && req.method === 'POST') {
      return res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          device_code: 'dev_uat_1',
          user_code: 'UAT-1234',
          verification_uri: 'https://staging.authkit.test/device',
          verification_uri_complete: 'https://staging.authkit.test/device?user_code=UAT-1234',
          interval: 5,
          expires_in: 300,
        }),
      );
    }
    if (req.url?.startsWith('/v1/packages') && req.method === 'GET') {
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ packages: [] }));
    }
    res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not found' }));
  });
  await new Promise<void>((ok) => uatHub.listen(0, '127.0.0.1', ok));
  const addr = uatHub.address() as { port: number };
  const uatHubUrl = `http://127.0.0.1:${addr.port}`;

  const uatDist = path.join(tmp, 'dist-uat');
  const prevEnv = process.env.VITE_MOGA_ENV;
  const prevHub = process.env.VITE_MOGA_HUB_URL;
  let uatServer: Awaited<ReturnType<typeof preview>> | null = null;
  try {
    // Guard: UAT build without VITE_MOGA_HUB_URL or targeting production Hub must fail before emitting a bundle
    process.env.VITE_MOGA_ENV = 'uat';
    delete process.env.VITE_MOGA_HUB_URL;
    await assert.rejects(
      build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'silent', build: { outDir: path.join(tmp, 'dist-bad-missing') } }),
      /refusing to fall back to production Hub/,
    );
    process.env.VITE_MOGA_HUB_URL = 'https://hub.trymoga.app';
    await assert.rejects(
      build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'silent', build: { outDir: path.join(tmp, 'dist-bad-prod') } }),
      /may not target production Hub/,
    );

    // Valid UAT build
    process.env.VITE_MOGA_HUB_URL = uatHubUrl;
    await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: uatDist } });
    uatServer = await preview({
      configFile: path.join(repo, 'web/vite.config.ts'),
      logLevel: 'error',
      build: { outDir: uatDist },
      preview: { port: 0, host: '127.0.0.1' },
    });
    const uatBase = uatServer.resolvedUrls!.local[0]!;
    const context = await browser.newContext();
    const prodHits: string[] = [];
    await context.route(/hub\.trymoga\.app/, (route) => {
      prodHits.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(uatBase);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const out = (await page.evaluate(async () => {
      const op = async (name: string, input: unknown) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
      return {
        hub: (globalThis as { mogaHubUrl?: string }).mogaHubUrl,
        signIn: await op('hub_sign_in', {}),
        search: await op('hub_search', {}),
        analytics: await op('analytics', {}),
      };
    })) as {
      hub?: string;
      signIn: { ok: boolean; result?: { user_code: string }; error?: string };
      search: { ok: boolean; error?: string };
      analytics: { ok: boolean; result?: { available: boolean } };
    };
    assert.equal(out.hub, uatHubUrl);
    assert.ok(out.signIn.ok, out.signIn.error);
    assert.equal(out.signIn.result?.user_code, 'UAT-1234');
    assert.ok(out.search.ok, out.search.error);
    assert.ok(out.analytics.ok);
    assert.equal(out.analytics.result?.available, false, 'UAT Studio Web must not use production analytics');
    assert.deepEqual(prodHits, [], 'UAT Studio Web must never request production Hub');
    assert.ok(
      seen.some((r) => r.method === 'POST' && r.url === '/v1/auth/device'),
      `expected sign-in on UAT Hub, got ${JSON.stringify(seen)}`,
    );
    assert.ok(
      seen.some((r) => r.method === 'GET' && r.url.startsWith('/v1/packages')),
      `expected Hub search on UAT Hub, got ${JSON.stringify(seen)}`,
    );
    await context.close();
  } finally {
    if (prevEnv === undefined) delete process.env.VITE_MOGA_ENV;
    else process.env.VITE_MOGA_ENV = prevEnv;
    if (prevHub === undefined) delete process.env.VITE_MOGA_HUB_URL;
    else process.env.VITE_MOGA_HUB_URL = prevHub;
    await uatServer?.close();
    await new Promise<void>((ok) => uatHub.close(() => ok()));
  }
});

test("the preview's media go to the stage's frame once, as files: a load carries the document's paths, not the bytes", { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const r = await page.evaluate(async () => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    // a 2x2 red picture
    const c = new OffscreenCanvas(2, 2);
    const g = c.getContext('2d')!;
    g.fillStyle = '#ff0000';
    g.fillRect(0, 0, 2, 2);
    const png = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    const img = await op('import_file', { name: 'dot.png', data: btoa(String.fromCharCode(...png)) });
    await op('put_composition', {
      name: 'files-check',
      composition: {
        version: 2,
        meta: { width: 320, height: 180, fps: 30, duration: 1, background: '#ffffff' },
        elements: [{ id: 'dot', type: 'image', start: 0, end: 1, props: { src: img.result.src, x: 160, y: 90, w: 320, h: 180 } }],
      },
    });
    // what the Studio asks for on the web: the document with its paths, and the stamp of each file it names
    const stage = await (await fetch('/api/stage?composition=files-check&inline=refs')).json();
    const stamp = await (await fetch('/api/media-stamp?path=media/dot.png')).json();
    // the stage page as the Studio's web view loads it: HTML in a frame with no origin of its own, strings only
    const html = await (await fetch('/runtime/stage.html')).text();
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.cssText = 'width:320px;height:180px';
    frame.srcdoc = html.replace(/<head>/i, `<head><base href="${location.origin}/runtime/stage.html">`);
    const said: { type: string; message?: string }[] = [];
    const heard = (type: string) =>
      new Promise<{ type: string; message?: string }>((ok) => {
        const look = () => {
          const m = said.find((x) => x.type === type || x.type === 'error');
          if (m) ok(m);
          else setTimeout(look, 50);
        };
        look();
      });
    addEventListener('message', (e) => {
      if (e.source !== frame.contentWindow || typeof e.data !== 'string') return;
      try {
        said.push(JSON.parse(e.data));
      } catch {}
    });
    document.body.appendChild(frame);
    await heard('hello');
    const blob = await (await fetch('/media/dot.png')).blob();
    const data = await new Promise<string>((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.readAsDataURL(blob);
    });
    frame.contentWindow!.postMessage(JSON.stringify({ type: 'files', files: { 'media/dot.png': data } }), '*');
    const load = JSON.stringify({ type: 'load', composition: 'files-check', doc: stage.doc, tokens: stage.tokens, seq: 1 });
    frame.contentWindow!.postMessage(load, '*');
    const loaded = await heard('loaded');
    return {
      media: stage.media,
      stamp,
      inDoc: JSON.stringify(stage.doc).includes('/media/dot.png'),
      dataInDoc: JSON.stringify(stage.doc).includes('data:'),
      loaded,
      loadBytes: load.length,
    };
  });
  assert.deepEqual(Object.keys(r.media), ['media/dot.png']);
  assert.equal(r.media['media/dot.png'], r.stamp.stamp);
  assert.ok(r.inDoc && !r.dataInDoc, 'the document names the file by its path, with no bytes in it');
  assert.equal(r.loaded.type, 'loaded', r.loaded.message);
  assert.deepEqual(errors, []);
});

test(
  'MOGA runs in a worker of the tab, and a render with sound goes through: the page draws the frames and mixes the sound',
  { timeout: 120_000 },
  async () => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    assert.ok(
      page.workers().some((w) => /engine-worker/.test(w.url())),
      `workers: ${page
        .workers()
        .map((w) => w.url())
        .join(', ')}`,
    );
    const r = await page.evaluate(async () => {
      const op = async (name: string, input: unknown) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
      // a second of a 440 Hz tone, as a 16-bit mono WAV
      const rate = 8000,
        n = rate;
      const wav = new DataView(new ArrayBuffer(44 + n * 2));
      const text = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
      text(0, 'RIFF');
      wav.setUint32(4, 36 + n * 2, true);
      text(8, 'WAVEfmt ');
      wav.setUint32(16, 16, true);
      wav.setUint16(20, 1, true);
      wav.setUint16(22, 1, true);
      wav.setUint32(24, rate, true);
      wav.setUint32(28, rate * 2, true);
      wav.setUint16(32, 2, true);
      wav.setUint16(34, 16, true);
      text(36, 'data');
      wav.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), true);
      const bytes = new Uint8Array(wav.buffer);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      const tone = await op('import_file', { name: 'tone.wav', data: btoa(bin) });
      const put = await op('put_composition', {
        name: 'worker-render',
        composition: {
          version: 2,
          meta: { width: 320, height: 180, fps: 30, duration: 1, background: '#3366ff' },
          elements: [{ id: 'tone', type: 'audio', start: 0, end: 1, props: { src: tone.result.src } }],
        },
      });
      const render = await op('render', { composition: 'worker-render', quality: 'draft' });
      return { tone, put, render };
    });
    assert.ok(r.tone.ok, r.tone.error);
    assert.ok(r.put.ok, r.put.error);
    assert.ok(r.render.ok, r.render.error);
    assert.deepEqual(errors, []);
  },
);

test('the Web Studio engine exports a standalone presentation the browser can play offline', { timeout: 120_000 }, () => verifyOfflineDeck(browser, base, tmp));

test('New composition opens the selected timeline in the tab', { timeout: 120_000 }, () => newComposition(browser, base, !!real));
