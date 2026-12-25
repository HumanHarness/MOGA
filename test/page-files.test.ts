// The files an `<Html>` page drawn by the browser is given (runtime/page-files.ts), and how a project's pages are
// served when they are opened by their address (ops/stage-server.ts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { init, parse } from 'es-module-lexer/minimal';
import { createContext } from '../ops/context.ts';
import { PROJECT } from '../runtime/page-document.ts';
import { fixedAddress, pageFiles, projectPath, webAddress } from '../runtime/page-files.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

const at = (u: string) => new URL(u, PROJECT);

test('a page reads files of its project, and not what MOGA keeps there', () => {
  for (const [u, file] of [
    ['pages/a.html', 'pages/a.html'],
    ['media/%E5%9B%BE%201.png', 'media/图 1.png'],
    ['pages/data.json', 'pages/data.json'],
    // made of a composition still in JSON, in the web version (ops/json-as-tsx.ts)
    ['out/engine/pages/0a1b/film-code/index.html', 'out/engine/pages/0a1b/film-code/index.html'],
    // the address has nothing above the project to name
    ['../../media/a.png', 'media/a.png'],
  ])
    assert.equal(projectPath(at(u!)), file);
  for (const u of [
    'moga.json',
    '.git/config',
    'pages/.env',
    'out/a.mp4',
    'out/engine/film.json',
    'out/engine/pages/../film.json',
    'node_modules/x/a.js',
    'chats/1.jsonl',
    'a%2F..%2Fb',
    '%2e%2e%2fa',
    'a%5Cb',
    'pages/',
    '',
  ])
    assert.throws(() => projectPath(at(u)), /cannot read this file/, u);
});

test('a page names files on the web at public https addresses only', () => {
  const own = ['app.moga.example'];
  for (const u of ['https://fonts.gstatic.com/a.woff2', 'https://8.8.8.8/a', 'https://172.32.0.1/a']) assert.ok(webAddress(new URL(u), own), u);
  for (const u of [
    'http://example.com/a',
    'https://app.moga.example/a',
    'https://app.moga.example./a',
    'https://user:word@example.com/a',
    'https://localhost/a',
    'https://a.localhost/a',
    'https://printer/a',
    'https://nas.local/a',
    'https://127.0.0.1/a',
    'https://2130706433/a',
    'https://0x7f.1/a',
    'https://10.1.2.3/a',
    'https://100.64.0.1/a',
    'https://169.254.169.254/a',
    'https://172.16.0.1/a',
    'https://192.168.1.1/a',
    'https://[::1]/a',
    'https://[::ffff:127.0.0.1]/a',
  ])
    assert.ok(!webAddress(new URL(u), own), u);
});

test('files on the web are read plainly, checked where they end up, and refused by their address', async () => {
  const asked: [string, RequestInit | undefined][] = [];
  const answer = (body: string, url: string, status = 200) => Object.defineProperty(new Response(body, { status }), 'url', { value: url });
  const files = pageFiles({
    read: async (p) =>
      p === 'a.css'
        ? new Response('body{}')
        : p === 'moga.json'
          ? Response.json({ pageDomains: ['cdn.example.com', 'example.com', 'unpkg.com'] })
          : new Response(null, { status: 404 }),
    three: 'https://app.moga.example/assets/three/',
    own: ['app.moga.example'],
    web: (async (u: string, init?: RequestInit) => {
      asked.push([u, init]);
      if (u.includes('moved')) return answer('x', 'https://cdn.example.com/moved-here.css');
      if (u.includes('elsewhere')) return answer('x', 'https://other.example.net/a.css');
      if (u.includes('home')) return answer('x', 'https://192.168.0.1/a.css');
      if (u.includes('gone')) return answer('', u, 404);
      if (u.includes('down')) throw new TypeError('Failed to fetch');
      return answer('ok', u);
    }) as typeof fetch,
  });
  const got = await files.file(new URL('https://example.com/moved.css'));
  assert.equal(got!.url.href, 'https://cdn.example.com/moved-here.css');
  assert.equal(asked[0]![1]!.credentials, 'omit');
  assert.equal(asked[0]![1]!.referrerPolicy, 'no-referrer');
  await files.file(new URL('https://example.com/moved.css#again'));
  assert.equal(asked.length, 1, 'read once');
  for (const name of ['home', 'gone', 'down'])
    await assert.rejects(files.file(new URL(`https://example.com/${name}.css`)), new RegExp(`https://example.com/${name}.css: `));
  await assert.rejects(files.file(new URL('https://192.168.0.1/a.css')), /public https address/);
  assert.equal(asked.length, 4, 'an address refused is not asked');
  await assert.rejects(files.file(new URL('https://fonts.example.org/a.css')), /https:\/\/fonts\.example\.org\/a\.css: .*read from fonts\.example\.org\./);
  assert.equal(asked.length, 4, 'nor one at a domain the project does not name');
  await assert.rejects(files.file(new URL('https://example.com/elsewhere.css')), /sent on to other\.example\.net, and .*read from other\.example\.net\./);
  // MOGA's own three.js stands for the same version of it, and for no other
  await files.file(new URL('https://unpkg.com/three@0.187.0/build/three.module.js'));
  await files.file(new URL('https://unpkg.com/three@0.150.0/build/three.module.js'));
  assert.deepEqual(
    asked.slice(5).map(([u]) => u),
    ['https://app.moga.example/assets/three/build/three.module.js', 'https://unpkg.com/three@0.150.0/build/three.module.js'],
  );
  assert.equal(await (await files.later(PROJECT + 'a.css'))!.text(), 'body{}');
  for (const u of [PROJECT + 'none.css', PROJECT + 'moga.json', 'https://example.com/a.css']) assert.equal(await files.later(u), null, u);
});

test('a page is told from one whose files on the web may be others the next time', async () => {
  const cases = JSON.parse(fs.readFileSync(new URL('../engine/fixture/outside/addresses.json', import.meta.url), 'utf8')) as Record<string, boolean>;
  for (const [u, fixed] of Object.entries(cases)) assert.equal(fixedAddress(u), fixed, u);
  const files = pageFiles({
    read: async (p) => (p === 'moga.json' ? Response.json({ pageDomains: ['fonts.example.com', 'unpkg.com'] }) : new Response('body{}')),
    three: 'https://app.moga.example/assets/three/',
    own: [],
    web: (async () => new Response('ok')) as typeof fetch,
  });
  for (const u of [PROJECT + 'a.css', 'https://unpkg.com/three@0.187.0/build/three.module.js', 'https://unpkg.com/gsap@3.13.0/dist/gsap.js'])
    await files.file(new URL(u));
  assert.equal(files.live(), undefined);
  await files.file(new URL('https://fonts.example.com/css2?family=Inter'));
  assert.match(files.live()!, /fonts\.example\.com/);
});

test("a page is told from one that reads a file its folder's hash does not cover", async () => {
  const files = pageFiles({ page: new URL(PROJECT + 'pages/card/index.html'), read: async () => new Response('x'), three: '', own: [] });
  for (const f of ['pages/card/index.html', 'pages/card/art/logo.svg']) await files.file(new URL(PROJECT + f));
  assert.equal(files.live(), undefined);
  // a folder whose name only begins the same
  await files.file(new URL(PROJECT + 'pages/cards/logo.svg'));
  assert.match(files.live()!, /cards\/logo\.svg from outside/);
});

test("a project's page or SVG opened by its address has an origin of its own", async (t) => {
  const { project } = createContext(tmpProject());
  const server = await listen(createHandler(project, { inTab: true }));
  t.after(() => (server.close(), server.closeAllConnections()));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const head = async (u: string) => {
    const r = await fetch(base + u);
    await r.arrayBuffer();
    return [r.status, r.headers.get('content-security-policy')];
  };
  for (const [dir, name] of [
    ['media', 'a.svg'],
    ['media', 'a.html'],
    ['media', 'A.HTML'],
    ['sites', 'b.html'],
    ['media', 'c.png'],
  ]) {
    fs.mkdirSync(path.join(project.dir, dir!), { recursive: true });
    fs.writeFileSync(path.join(project.dir, dir!, name!), 'x');
    assert.deepEqual(await head(`/${dir}/${name}`), [200, name!.endsWith('png') ? null : 'sandbox allow-scripts'], `${dir}/${name}`);
  }
  assert.deepEqual(await head('/runtime/engine-stage.html'), [200, null], "MOGA's own pages keep theirs");
});

test("the desktop's stage loads with no package named in a static import: its files are served as they are", async () => {
  await init();
  const root = path.join(import.meta.dirname, '..');
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const { n, d } of parse(stripTypeScriptTypes(fs.readFileSync(file, 'utf8')))[0]) {
      if (d !== -1 || n === undefined) continue; // import() and import.meta
      assert.match(n, /^\.{0,2}\//, `${path.relative(root, file)} imports ${n}`);
      if (n.startsWith('.')) visit(path.resolve(path.dirname(file), n));
    }
  };
  for (const f of ['engine-stage.ts', 'engine-worker.ts']) visit(path.join(root, 'runtime', f));
  assert.ok(seen.has(path.join(root, 'runtime/page-files.ts')), 'the files that read a page are among them');
});
