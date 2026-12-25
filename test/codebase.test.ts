// A product codebase linked where it is: the library lists it, @ finds its files (the look first), the agent reads them,
// and a mention carries the file to every engine.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { leftOut } from '../ops/cloud.ts';
import { itemsIn } from '../ops/organize.ts';
import type { Message } from '../agent/chat.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

const app = fs.mkdtempSync(path.join(os.tmpdir(), 'tobs-web-'));
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(app, rel)), { recursive: true });
  fs.writeFileSync(path.join(app, rel), text);
};
put('src/theme/tokens.ts', "export const primary = '#3b5bdb';\nexport const radius = 16;\n");
put('src/components/Button.tsx', 'export function Button() {\n  return <button className="rounded-full">Send</button>;\n}\n');
put('src/components/ChatList.tsx', 'export const ChatList = () => null;\n');
put('src/styles/app.css', ':root { --surface: #fff; }\n');
put('src/lib/api.ts', 'export const get = () => 1;\n');
put('README.md', '# Tobs\n');
put('node_modules/react/index.js', 'module.exports = {};\n');
put('dist/bundle.js', 'x\n');
put('assets/logo.bin', 'x');

test('a codebase is linked where it is, and the library lists it', async () => {
  await assert.rejects(run('link_codebase', { path: 'relative/dir' }), /absolute/);
  const c = await run('link_codebase', { path: app, name: 'tobs-web' });
  assert.equal(c.name, 'tobs-web');
  // what was written, not what was installed or built; only source
  assert.equal(c.files, 6);
  assert.deepEqual(c.tokens, ['src/theme/tokens.ts']);
  assert.equal(c.components, 2);
  assert.equal(c.styles, 1);
  // linking the same folder again changes nothing
  assert.equal((await run('link_codebase', { path: app })).name, 'tobs-web');
  assert.deepEqual(
    (await run('list_codebases', {})).map((x: { name: string }) => x.name),
    ['tobs-web'],
  );
  const cfg = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8'));
  assert.deepEqual(cfg.codebases, [{ name: 'tobs-web', path: app }]);
  const lib = await run('browse', { kind: ['codebase'] });
  assert.equal(lib.items.length, 1);
  assert.match(lib.items[0].detail, /代码库 · 6 个文件 · 2 个组件 · 1 个设计令牌文件/);
});

test('@ searches files and folders through browse: the look first, fuzzy letters too', async () => {
  const find = async (q: string) => (await run('browse', { kind: ['code'], q })).items.map((r: { name: string }) => r.name);
  assert.deepEqual((await find('btn'))[0], 'tobs-web/src/components/Button.tsx');
  assert.deepEqual((await find('components'))[0], 'tobs-web/src/components');
  assert.deepEqual((await find('components chat'))[0], 'tobs-web/src/components/ChatList.tsx');
  assert.ok((await find('theme')).includes('tobs-web/src/theme/tokens.ts'));
  // the library itself lists no files unless asked for them
  assert.equal((await run('browse', { q: 'button' })).items.filter((r: { kind: string }) => r.kind === 'code').length, 0);
  // and MOGA adds no file tools: the agent reads with its own
  assert.ok(!registry.operations.some((o: { name: string }) => o.name === 'read_code' || o.name === 'code_files'));
});

test('a mention of a code file carries the file; one of a codebase, its token files', () => {
  const chat = ctx.chats.create('deepseek');
  const m = {
    id: 'm1',
    role: 'user' as const,
    text: '照这个按钮做',
    at: '',
    refs: [
      { kind: 'code' as const, id: 'tobs-web/src/components/Button.tsx' },
      { kind: 'codebase' as const, id: 'tobs-web' },
    ],
  };
  const words = ctx.chats.compose(chat, m);
  assert.match(words, /<mention kind="code" codebase="tobs-web" path="[^"]+[\\/]src[\\/]components[\\/]Button.tsx" role="component"\/>/);
  assert.match(words, /<mention kind="codebase" name="tobs-web"[^>]*>\n {2}<tokens path="[^"]+[\\/]src[\\/]theme[\\/]tokens.ts"\/>/);
  const folder = ctx.chats.compose(chat, { ...m, refs: [{ kind: 'code' as const, id: 'tobs-web/src/components' }] });
  assert.match(folder, /<mention kind="code-folder" codebase="tobs-web" path="[^"]+[\\/]src[\\/]components"\/>/);
  assert.match(ctx.chats.system(chat), /product's own source is linked \(tobs-web at /);
});

test('unlinking leaves the folder alone', async () => {
  assert.deepEqual(await run('unlink_codebase', { name: 'tobs-web' }), { unlinked: 'tobs-web' });
  assert.ok(fs.existsSync(path.join(app, 'src/components/Button.tsx')));
  assert.deepEqual(await run('list_codebases', {}), []);
  assert.doesNotMatch(ctx.chats.system(ctx.chats.create('deepseek')), /product's own source/);
});

test('a folder picked in a browser is copied into the project on this device, brought up to date when picked again, and goes when unlinked', async () => {
  const file = path.join(ctx.project.dir, 'moga.json');
  const linked = () => JSON.parse(fs.readFileSync(file, 'utf8')).codebases as { name: string; path: string }[] | undefined;
  const send = (files: Record<string, string>, name = 'web') =>
    run('link_codebase', { name, files: Object.entries(files).map(([p, text]) => ({ path: p, data: Buffer.from(text).toString('base64') })) });
  const first = await send({ 'src/theme/tokens.ts': 'export const primary = 1;', 'src/components/Button.tsx': 'old', '.storybook/main.ts': 'x' });
  assert.deepEqual([first.name, first.files, first.components, first.tokens], ['web', 3, 1, ['src/theme/tokens.ts']]);
  const [was] = linked()!;
  // kept in the project, where the copy of a renamed, moved or duplicated project still finds it; never uploaded or packed
  assert.ok(!path.isAbsolute(was!.path) && leftOut(was!.path + '/src/components/Button.tsx'));
  // the agent is told where its file tools find it, and @ finds its files
  assert.ok(ctx.chats.system(ctx.chats.create('deepseek')).includes(`web at ${first.path}`));
  assert.equal(fs.readFileSync(path.join(first.path, 'src/components/Button.tsx'), 'utf8'), 'old');
  assert.equal((await run('browse', { kind: ['code'], q: 'button' })).items[0].name, 'web/src/components/Button.tsx');

  // picked again after a change: the new files, none of the old
  const again = await send({ 'src/theme/tokens.ts': 'export const primary = 2;', 'src/components/Button.tsx': 'new' });
  assert.deepEqual([again.name, again.files, linked()!.length], ['web', 2, 1]);
  assert.equal(fs.readFileSync(path.join(again.path, 'src/components/Button.tsx'), 'utf8'), 'new');
  assert.ok(!fs.existsSync(first.path));
  // another product whose folder has the same name is another codebase
  const other = await send({ 'app/page.tsx': 'x', 'app/globals.css': 'y' });
  assert.deepEqual([other.name, linked()!.length], ['web-2', 2]);
  assert.equal((await send({ 'app/page.tsx': 'z', 'app/globals.css': 'y' })).name, 'web-2');
  assert.ok(fs.existsSync(again.path));

  // nothing outside the folder is written, and a refused folder changes nothing
  const before = fs.readFileSync(file, 'utf8');
  for (const bad of ['../../moga.ts', '/etc/a.ts', 'a/../../b.ts', 'a\\..\\b.ts', '.env.json', 'node_modules/x/a.js', 'photo.png'])
    await assert.rejects(send({ 'src/ok.ts': 'x', [bad]: 'x' }, 'bad'), /not a source file/, bad);
  await assert.rejects(run('link_codebase', { name: 'none' }), /path, or its files/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.equal(fs.readdirSync(path.join(ctx.project.dir, '.moga/code')).length, 2);

  // the product's source stays here: a copy of the project for someone else has none of it, as with a folder linked where it is
  const out = await run('export_project', { to: fs.mkdtempSync(path.join(os.tmpdir(), 'moga-to-')) });
  assert.ok(fs.existsSync(path.join(out.dir, 'moga.json')) && !fs.existsSync(path.join(out.dir, '.moga/code')));
  const packed = Object.keys(unzipSync(new Uint8Array(fs.readFileSync((await run('pack_project', {})).file))));
  assert.ok(packed.includes('moga.json') && !packed.some((f) => f.includes('Button.tsx')));

  await run('unlink_codebase', { name: 'web' });
  await run('unlink_codebase', { name: 'web-2' });
  assert.equal(linked(), undefined);
  assert.deepEqual(fs.readdirSync(path.join(ctx.project.dir, '.moga/code')), []);
});

test('a codebase an older project cloned from an address is read as the folder it is, and an address links nothing', async () => {
  // what MOGA wrote when link_codebase still took a Git remote (#2509)
  const file = path.join(ctx.project.dir, 'moga.json');
  const old = { name: 'cloned', path: app, url: 'https://example.invalid/tobs/web.git' };
  const cfg = { ...JSON.parse(fs.readFileSync(file, 'utf8')), codebases: [old] };
  fs.writeFileSync(file, JSON.stringify(cfg));
  ctx.project.config.codebases = cfg.codebases;
  const [c] = await run('list_codebases', {});
  assert.ok(c.name === 'cloned' && !c.missing && c.files > 0);
  assert.equal((await run('link_codebase', { path: app })).name, 'cloned');
  await assert.rejects(run('link_codebase', { path: old.url }), /absolute path/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).codebases, [old]);
  await run('unlink_codebase', { name: 'cloned' });
  assert.ok(fs.existsSync(app));
});

test('an older project that kept a website still draws with its colours and fonts, and what mentions it stays readable', async () => {
  // what MOGA wrote when it still captured websites (#2420)
  const dir = path.join(ctx.project.dir, 'sites', 'tobs-dev');
  fs.mkdirSync(path.join(dir, 'html'), { recursive: true });
  const site = {
    name: 'tobs-dev',
    url: 'https://tobs.dev/',
    title: 'Tobs',
    captured: '2026-01-01T00:00:00Z',
    shots: { light: 'sites/tobs-dev/light.png' },
    parts: [{ heading: 'Tobs', text: '', x: 24, y: 97, w: 1392, h: 493, html: '/sites/tobs-dev/html/part-1.html', elements: [] }],
    fonts: '/sites/tobs-dev/fonts.css',
    style: {
      description: '',
      colors: [{ color: 'rgb(246, 231, 193)', share: 1, as: 'background' }],
      vars: { '--accent': '#3b5bdb', '--px': '4px' },
      darkVars: { '--accent': '#8c9eff', '--px': '4px' },
      fonts: [{ family: 'Fusion Pixel', share: 0.8 }],
      radii: [],
      headings: [],
      buttons: [],
    },
  };
  fs.writeFileSync(path.join(dir, 'site.json'), JSON.stringify(site));
  // its colours are tokens of the project, light and dark
  const tok = await run('list_tokens', { type: 'color' });
  const accent = tok.find((t: { ref: string }) => t.ref === '{site.tobs-dev.accent}');
  assert.deepEqual([accent.value, accent.dark], ['#3b5bdb', '#8c9eff']);
  assert.ok(!tok.some((t: { ref: string }) => t.ref === '{site.tobs-dev.px}'));
  // a film with a piece of the page loads its fonts
  await run('put_composition', {
    name: 'promo',
    composition: {
      meta: { fps: 30, width: 1920, height: 1080, duration: 1 },
      elements: [{ id: 'hero', type: 'html', props: { x: 960, y: 540, w: 800, src: '/sites/tobs-dev/html/part-1.html' } }],
    },
  });
  assert.deepEqual(ctx.project.stageDoc('promo').meta?.fonts, ['/sites/tobs-dev/fonts.css']);
  // a site without colour properties gives its most used colours
  fs.writeFileSync(path.join(dir, 'site.json'), JSON.stringify({ ...site, style: { ...site.style, vars: {} } }));
  assert.ok((await run('list_tokens', { type: 'color' })).some((t: { ref: string }) => t.ref === '{site.tobs-dev.bg-1}'));

  // the library lists no websites, and a folder one was filed in still opens and bundles
  const filed = path.join(ctx.project.dir, 'library', 'folders.json');
  fs.mkdirSync(path.dirname(filed), { recursive: true });
  fs.writeFileSync(filed, JSON.stringify({ folders: ['brand'], items: { 'site:tobs-dev': 'brand' }, tags: { 'site:tobs-dev': ['look'] } }));
  assert.deepEqual((await run('browse', { folder: 'brand' })).items, []);
  assert.deepEqual(itemsIn(ctx.project, 'brand'), []);

  // an old message that points at it, or asked for its promo, is plain words now
  const old = {
    id: 'm3',
    role: 'user',
    text: '做个宣传片',
    at: '',
    refs: [{ kind: 'site', id: 'tobs-dev', label: 'Tobs' }],
    skill: 'site-promo',
  } as unknown as Message;
  const words = ctx.chats.compose(ctx.chats.create('deepseek'), old, true);
  assert.match(words, /^@Tobs$/m);
  assert.doesNotMatch(words, /<mention|<skill/);
});
