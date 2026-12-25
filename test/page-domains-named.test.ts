// The 4.0 → 5.0 step of the format (core/page-domains-named.ts): a project from before pages were held to a list of
// domains is given those its pages write out, once, and shown to the person as any list that came from elsewhere.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { FORMAT } from '../core/format-version.ts';
import { withDomains } from '../core/page-domains-named.ts';
import type { PageDomains } from '../core/page-domains.ts';
import { applyAll, parseFile, type Files } from '../core/sync-patch.ts';
import { runOn } from '../hub/engine/run.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { versionFile } from '../ops/version-files.ts';
import { jsonProject, legacyComponent, seedComponent } from './helpers.ts';

// where a cloud agent's call works (hub/engine/run.ts): the container's own folder is not there to write in on a computer
process.env.MOGA_ENGINE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-calls-'));
after(() => fs.rmSync(process.env.MOGA_ENGINE_ROOT!, { recursive: true, force: true }));

const film = (html: string) => `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1}>
    <Rect id="dot" w={10} h={10} fill="#ffffff" />
    ${html}
  </Composition>
);
`;
const layer = '<Html id="page" src="pages/one/index.html" w={320} h={180} />';
const named = (texts: Record<string, string>, html = layer, config: object = {}) =>
  (withDomains(config, [parseTsx(film(html))], { paths: Object.keys(texts), read: (f) => texts[f] }) as { pageDomains?: string[] }).pageDomains;

test('the domains a page writes out to load from are found, and those it only mentions are not', () => {
  const page = (body: string) => named({ 'pages/one/index.html': body });
  const loads: Record<string, string> = {
    '<script src="https://a.example.com/x.js"></script>': 'a.example.com',
    "<img src='https://b.example.com/x.png'>": 'b.example.com',
    '<img src=https://c.example.com/x.png>': 'c.example.com',
    '<img srcset="one.png 1x, https://d.example.com/2.png 2x">': 'd.example.com',
    '<style>@import "https://e.example.com/x.css";</style>': 'e.example.com',
    '<style>.a { background: url(https://f.example.com/x.png) }</style>': 'f.example.com',
    '<script type="importmap">{ "imports": { "gsap": "https://g.example.com/gsap" } }</script>': 'g.example.com',
    '<script type="module">import x from "https://h.example.com/x"</script>': 'h.example.com',
    "<script>const base = 'https://i.example.com/models/'; load(base + name)</script>": 'i.example.com',
    '<script>fetch(`https://j.example.com/data`)</script>': 'j.example.com',
    // a string that ends as a comment begins hides nothing after it
    '<script>const a = "//"; load("https://k.example.com/x")</script>': 'k.example.com',
  };
  for (const [body, domain] of Object.entries(loads)) assert.deepEqual(page(body), [domain], body);
  for (const body of [
    '<a href="https://a.example.com/">site</a>',
    '<!-- <script src="https://a.example.com/x.js"></script> -->',
    '<script>// see "https://a.example.com/x.js"\n/* "https://a.example.com/x.js" */</script>',
    '<style>/* url(https://a.example.com/x.png) */</style>',
    '<meta property="og:image" content="https://a.example.com/x.png">',
    '<p>Read https://a.example.com/x.png</p>',
    // not to be read from anyway: another machine's network, and the three.js MOGA ships
    '<script src="https://192.168.1.2/x.js"></script><script src="http://a.example.com/x.js"></script>',
    '<script src="https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js"></script>',
  ])
    assert.equal(page(body), undefined, body);
  // what its sheets name is at another domain, which only they say
  assert.deepEqual(page('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">'), ['fonts.googleapis.com', 'fonts.gstatic.com']);
});

test("which files are a page's, and what the list was, are kept to", () => {
  const load = (n: string) => `<img src="https://${n}.example.com/x.png">`;
  const texts = {
    'pages/one/index.html': load('page'),
    'pages/one/lib.js': 'const docs = "https://docs.example.com/errors/"; import("https://lib.example.com/x"); pic.src = "https://pic.example.com/x"',
    'packages/@a/b/page/index.html': load('pack'),
    'media/deck/index.html': load('deck'),
    'sites/shop/index.html': load('captured'),
    'documents/brief.html': load('brief'),
  };
  assert.deepEqual(named(texts), ['lib.example.com', 'pack.example.com', 'page.example.com', 'pic.example.com']);
  assert.ok(named(texts, '<Html id="page" src="./media/deck/index.html" w={9} h={9} />')!.includes('deck.example.com'));
  // no page is shown, so nothing is read
  assert.equal(named(texts, ''), undefined);
  assert.deepEqual(named({}, '<Html id="page" src="https://site.example.com/page" param:img="https://img.example.com/a.png" w={9} h={9} />'), [
    'img.example.com',
    'site.example.com',
  ]);
  assert.deepEqual(named({ 'pages/one/index.html': load('page') }, layer, { pageDomains: ['z.example.com'] }), ['page.example.com', 'z.example.com']);
  // as many as a project may name, those it named first
  const many = Array.from({ length: 80 }, (_, i) => load(`d${i}`)).join('');
  const most = named({ 'pages/one/index.html': many }, layer, { pageDomains: ['z.example.com'] })!;
  assert.equal(most.length, 50);
  assert.ok(most.includes('z.example.com'));
});

const old = (): Files => ({
  'moga.json': { name: 'Before', format: '4.0' },
  'compositions/film.tsx': parseFile('compositions/film.tsx', film(layer)),
  'pages/one/index.html': '<!doctype html><script src="https://cdn.example.com/x.js"></script>',
});
function onDisk() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-domains-'));
  for (const [f, v] of Object.entries({ ...old(), 'compositions/film.tsx': film(layer) })) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v));
  }
  const ctx = createContext(dir);
  return { dir, ctx, config: () => JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { format: string; pageDomains?: string[] } };
}

test('an older project is given its domains when it is opened, shows them, and is not given back one taken away', async () => {
  const { ctx, config } = onDisk();
  const domains = (i = {}) => registry.run('page_domains', i, ctx) as Promise<PageDomains>;
  await registry.run('convert_project', {}, ctx);
  assert.equal(config().format, FORMAT);
  assert.deepEqual(await domains(), { domains: ['cdn.example.com'], unseen: ['cdn.example.com'] });
  await domains({ remove: ['cdn.example.com'] });
  await registry.run('convert_project', {}, ctx);
  assert.deepEqual((await domains()).domains, []);
  // a project in today's format is never read for more
  fs.appendFileSync(path.join(ctx.project.dir, 'pages/one/index.html'), '<img src="https://later.example.com/x.png">');
  await registry.run('convert_project', {}, ctx);
  assert.equal(config().pageDomains, undefined);
});

test('a version from before, and an older project an agent edits in the cloud, name the same domains', async () => {
  const { ctx } = onDisk();
  await registry.run('set_layers', { composition: 'film', elements: ['dot'], label: 'red' }, ctx);
  const [{ id }] = (await registry.run('history', {}, ctx)) as [{ id: string }];
  assert.deepEqual((versionFile(ctx.project, id, 'moga.json') as { pageDomains: string[] }).pageDomains, ['cdn.example.com']);
  const files = old();
  applyAll(files, (await runOn(old(), 'set_layers', { composition: 'film', elements: ['dot'], label: 'red' })).changes);
  assert.deepEqual((files['moga.json'] as { pageDomains: string[] }).pageDomains, ['cdn.example.com']);
});

test("a project still in JSON names what its own components' pages read", async () => {
  const dir = jsonProject('components');
  seedComponent(dir, { ...legacyComponent, tag: 'web-caption', code: `import 'https://cdn.example.com/lib.js';\n${legacyComponent.code}` });
  fs.writeFileSync(
    path.join(dir, 'compositions/web.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 320, height: 180, fps: 30, duration: 1 },
      elements: [{ id: 'caption', type: 'component', props: { tag: 'web-caption', attrs: { label: 'Hi' } } }],
    }),
  );
  await registry.run('convert_project', {}, createContext(dir));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')).pageDomains, ['cdn.example.com']);
});
