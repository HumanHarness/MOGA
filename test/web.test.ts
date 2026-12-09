// The web version's Worker (DP9) relays only the providers it lists, only for its own pages, and passes the key through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker, { relay } from '../web/worker.ts';

const assets = { fetch: async () => new Response('asset') };

test('the relay refuses unknown providers and other sites', async () => {
  assert.equal((await relay(new Request('https://trymoga.app/relay/evil/x', { method: 'POST' }))).status, 404);
  const other = new Request('https://trymoga.app/relay/opencode-go/chat/completions', { method: 'POST', headers: { origin: 'https://example.com' } });
  assert.equal((await relay(other)).status, 403);
  assert.equal((await relay(new Request('https://trymoga.app/relay/opencode-go/models', { method: 'DELETE' }))).status, 405);
});

test('the relay forwards the key and the body to the provider, and nothing else', async (t) => {
  const seen: { url: string; headers: Headers; body: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    seen.push({ url, headers: new Headers(init.headers), body: new TextDecoder().decode(init.body as ArrayBuffer) });
    return new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'set-cookie': 'x=1' } });
  });
  const res = await relay(
    new Request('https://trymoga.app/relay/opencode-go/chat/completions', {
      method: 'POST',
      headers: { origin: 'https://trymoga.app', authorization: 'Bearer k', cookie: 'secret=1', 'content-type': 'application/json' },
      body: '{"model":"m"}',
    }),
  );
  assert.equal(await res.text(), '{"ok":true}');
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(seen[0].url, 'https://opencode.ai/inference/go/v1/chat/completions');
  assert.equal(seen[0].headers.get('authorization'), 'Bearer k');
  assert.equal(seen[0].headers.get('cookie'), null);
  assert.equal(seen[0].body, '{"model":"m"}');
});

test('pages come from the assets, and www goes to the apex', async () => {
  assert.equal(await (await worker.fetch(new Request('https://trymoga.app/'), { ASSETS: assets, BROWSER: {} as never })).text(), 'asset');
  const www = await worker.fetch(new Request('https://www.trymoga.app/a?b=1'), { ASSETS: assets, BROWSER: {} as never });
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://trymoga.app/a?b=1');
});

test('the stage and engine pages are marked no-transform, so Cloudflare adds no analytics beacon to them; the Studio page keeps it', async () => {
  const html = {
    fetch: async (req: Request) =>
      new Response('<!doctype html>', {
        headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=0, must-revalidate', 'x-path': new URL(req.url).pathname },
      }),
  };
  const get = async (p: string) =>
    (await worker.fetch(new Request(`https://app.trymoga.app${p}`), { ASSETS: html, BROWSER: {} as never })).headers.get('cache-control');
  for (const p of ['/stage', '/stage.html', '/engine', '/engine.html']) assert.equal(await get(p), 'public, max-age=0, must-revalidate, no-transform', p);
  for (const p of ['/', '/index.html', '/stages']) assert.equal(await get(p), 'public, max-age=0, must-revalidate', p);
});

test('capture opens only http(s) sites, only for pages on its own origin', async () => {
  const post = (body: unknown, origin = 'https://trymoga.app') =>
    worker.fetch(new Request('https://trymoga.app/capture', { method: 'POST', headers: { origin }, body: JSON.stringify(body) }), {
      ASSETS: assets,
      BROWSER: {} as never,
    });
  assert.equal((await post({ url: 'https://news.ycombinator.com/' }, 'https://evil.example')).status, 403);
  assert.equal((await post({ url: 'file:///etc/passwd' })).status, 400);
  assert.equal((await post({ url: 'not a url' })).status, 400);
});

test('every provider a page cannot call has a relay to its own URL', async () => {
  const { RELAYS } = await import('../web/worker.ts');
  const { PROVIDERS } = await import('../agent/providers.ts');
  // a relay to a host (relayPath) reaches the provider's URL with that path after it
  for (const p of PROVIDERS.filter((p) => !p.browser)) assert.equal(RELAYS[p.id] + (p.relayPath ?? ''), p.url, p.id);
});

test("the tab's build gives Node's import.meta.dirname a value: without it ops/taste.ts throws as the page starts", async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../web/vite.config.ts', import.meta.url), 'utf8'));
  assert.match(src, /'import\.meta\.dirname':/);
});

test("the tab's build has zlib, so pngjs reads and writes PNGs: without it preview_component's trim (a component's library cover) throws", async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../web/vite.config.ts', import.meta.url), 'utf8'));
  assert.match(src, /include: \[[^\]]*'zlib'/);
});

test('without esbuild (the tab), a component in TypeScript draws from the build made for its exact files', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { addPrebuilt, contentKey, moduleCode } = await import('../ops/components.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-prebuilt-'));
  const folder = path.join(dir, 'components', 'x-ts');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'component.ts'), 'export default class extends HTMLElement { renderAt(t: number) {} }\n');
  const proc = process as { getBuiltinModule?: unknown };
  const real = proc.getBuiltinModule;
  proc.getBuiltinModule = undefined;
  try {
    assert.throws(() => moduleCode(dir, 'x-ts'), /desktop app/);
    addPrebuilt({ [contentKey(folder)]: 'export default class {}' });
    assert.equal(moduleCode(dir, 'x-ts'), 'export default class {}');
    // a change to any of its files is a different component: the old build does not stand in for it
    fs.appendFileSync(path.join(folder, 'component.ts'), '// changed\n');
    assert.throws(() => moduleCode(dir, 'x-ts'), /desktop app/);
  } finally {
    proc.getBuiltinModule = real;
  }
});

test('a code layer imports three.js by name: from MOGA beside the stage on the desktop, the same version from a CDN on the web', async () => {
  const { codePage, THREE_VERSION } = await import('../runtime/code.ts');
  const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8'));
  assert.equal(THREE_VERSION, pkg.dependencies.three);
  const cfg = { fps: 30, width: 100, height: 100, seed: 1, drive: 'auto' as const, theme: 'light' as const, colors: {} };
  const map = (page: string) => JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(page)![1]).imports;
  assert.deepEqual(map(codePage('', cfg, 'http://127.0.0.1:9/p/x/')), {
    three: 'http://127.0.0.1:9/p/x/node_modules/three/build/three.module.js',
    'three/addons/': 'http://127.0.0.1:9/p/x/node_modules/three/examples/jsm/',
  });
  assert.equal(map(codePage('', cfg, '')).three, `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build/three.module.js`);
  // a page with its own import map keeps it (a page may have only one)
  const own = codePage('<script type="importmap">{"imports":{}}</script>', cfg, '');
  assert.equal(own.match(/type="importmap"/g)!.length, 1);
});

test('what a tab cannot run names real operations, fields and values, and the web agent gets none of it', async () => {
  const { DESKTOP_ONLY, DESKTOP_ONLY_INPUTS, webRefusal, webTool } = await import('../agent/web-note.ts');
  const { registry } = await import('../ops/registry.ts');
  const ops = new Map(registry.operations.map((o) => [o.name, o]));
  for (const name of Object.keys(DESKTOP_ONLY)) assert.ok(ops.has(name), `no operation ${name}`);
  for (const [name, fields] of Object.entries(DESKTOP_ONLY_INPUTS)) {
    const props = ops.get(name)?.input.properties as Record<string, unknown>;
    for (const [k, c] of Object.entries(fields)) {
      assert.ok(props?.[k], `${name} has no input ${k}`);
      for (const v of c.values ?? []) assert.ok(JSON.stringify(props[k]).includes(JSON.stringify(v)), `${name}.${k} has no value ${v}`);
    }
  }
  assert.equal(webTool('preview', ops.get('preview')!.input), null);
  assert.equal(webTool('render', ops.get('render')!.input), null);
  assert.equal(webTool('export_html', ops.get('export_html')!.input), null);
  assert.match(webRefusal('export_html', {})!, /person's to do in the Studio/);
  const link = webTool('link_codebase', ops.get('link_codebase')!.input)!;
  assert.ok(!('url' in link.properties) && 'path' in link.properties);
  const search = JSON.stringify(webTool('search', ops.get('search')!.input));
  assert.ok(!search.includes('"computer_file"') && search.includes('"composition"'));
  assert.match(webRefusal('preview', {})!, /not available in MOGA's web version: .*look with from\/to/);
  assert.match(webRefusal('link_codebase', { url: 'https://github.com/a/b' })!, /link_codebase with url .*git/);
  assert.match(webRefusal('search', { kind: ['computer_file'] })!, /search with kind computer_file/);
  assert.equal(webRefusal('search', { kind: 'composition' }), undefined);
  assert.equal(webRefusal('look', { t: [1, 2] }), undefined);
});

test("a public link (/s/<token>) is the Studio's own page, its scripts loaded from the root, kept out of search engines", async () => {
  const asked: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (r: Request) => (
        asked.push(new URL(r.url).pathname),
        new Response('<html><head><script src="nsh-prefetch.1.js"></script></head>', { headers: { 'content-type': 'text/html' } })
      ),
    },
  };
  const res = await worker.fetch(new Request(`https://app.trymoga.app/s/sh_${'a'.repeat(64)}.abcdefghijklmnopqrstuv?c=main`), env as never);
  assert.deepEqual(asked, ['/']);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  // its relative scripts load from the root, not from /s/: the page starts
  assert.match(await res.text(), /^<html><head><base href="\/"><script src="nsh-prefetch\.1\.js">/);
  // a link made before links named their room (sh_<secret>) is the same page
  await worker.fetch(new Request('https://app.trymoga.app/s/sh_abcdefghijklmnopqrstuv'), env as never);
  await worker.fetch(new Request('https://app.trymoga.app/s/nope'), env as never);
  assert.deepEqual(asked, ['/', '/', '/s/nope']);
});

test('MOGA calls that miss the tab are answered at the edge, and a missed analytics report counts as sent so it cannot loop', async () => {
  let looked = 0;
  const env = { ASSETS: { fetch: async () => (looked++, new Response('not found', { status: 404 })) }, BROWSER: {} as never };
  const call = (p: string) => worker.fetch(new Request(`https://app.trymoga.app${p}`, { method: 'POST', body: '{}' }), env);
  for (const p of ['/api/ops/track', '/p/p0123456789/api/ops/track']) {
    const r = await call(p);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, result: null });
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  for (const p of ['/api/ops/compositions', '/p/p0123456789/api/ops/list_chats']) {
    const r = await call(p);
    assert.equal(r.status, 503);
    assert.equal(((await r.json()) as { ok: boolean }).ok, false);
  }
  assert.equal(looked, 0);
});

test('the Worker runs first only on the paths it answers, so the rest of the tab app is served as free assets', async () => {
  const { API, SHARED, UNMEASURED } = await import('../web/worker.ts');
  const conf = fs.readFileSync(path.join(import.meta.dirname, '../web/wrangler.jsonc'), 'utf8');
  const first = JSON.parse(/"run_worker_first":\s*(\[[^\]]*\])/.exec(conf)![1]!) as string[];
  const routed = (p: string) => first.some((r) => (r.endsWith('/*') ? p.startsWith(r.slice(0, -1)) : p === r));
  for (const p of [
    '/relay/anthropic/messages',
    '/capture',
    '/api/ops/track',
    '/p/p0123456789/api/ops/track',
    `/s/sh_${'a'.repeat(22)}`,
    '/stage',
    '/stage.html',
    '/engine',
    '/engine.html',
  ]) {
    assert.ok(routed(p), `${p} reaches the Worker`);
  }
  for (const p of ['/', '/assets/index-abc.js', '/fonts/a.woff2', '/sw.js']) {
    assert.ok(!routed(p), `${p} is a free asset`);
    assert.ok(!API.test(p) && !SHARED.test(p) && !UNMEASURED.test(p));
  }
});

test('an event stream that misses the tab is held open, so an old tab does not ask for it again every second', async () => {
  const env = { ASSETS: { fetch: async () => new Response('', { status: 404 }) }, BROWSER: {} as never };
  const r = await worker.fetch(new Request('https://app.trymoga.app/p/p0123456789/api/events'), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'text/event-stream');
  const reader = r.body!.getReader();
  const first = await reader.read();
  assert.match(new TextDecoder().decode(first.value), /^: MOGA is not running/);
  // nothing more comes, and the stream does not end
  const next = await Promise.race([reader.read().then(() => 'read'), new Promise((ok) => setTimeout(() => ok('open'), 50))]);
  assert.equal(next, 'open');
  await reader.cancel();
});

test('a file this version lacks is never kept by the browser: for seconds after a deploy, the page and its scripts can come from different versions', async () => {
  // _headers marks every /assets/ answer immutable for a year, a miss too; kept, the loading tile's retry would fail
  const env = {
    ASSETS: {
      fetch: async () =>
        new Response('', {
          status: 404,
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
        }),
    },
    BROWSER: {} as never,
  };
  const res = await worker.fetch(new Request('https://app.trymoga.app/assets/boot-gone.js'), env);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  // a file that is there keeps its year
  const there = {
    ASSETS: {
      fetch: async () =>
        new Response('x', {
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
        }),
    },
    BROWSER: {} as never,
  };
  assert.equal(
    (await worker.fetch(new Request('https://app.trymoga.app/assets/boot-here.js'), there)).headers.get('cache-control'),
    'public, max-age=31536000, immutable',
  );
});
