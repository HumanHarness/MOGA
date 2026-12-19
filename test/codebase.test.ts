// A product codebase linked where it is: the library lists it, @ finds its files (the look first), the agent reads them,
// and a mention carries the file to every engine.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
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

test('a Git remote is told from a path, and named by its repository', async () => {
  const { isGitUrl, repoName } = await import('../ops/codebases.ts');
  assert.ok(isGitUrl('https://github.com/humanharness/moga.git'));
  assert.ok(isGitUrl('git@github.com:humanharness/moga.git'));
  assert.ok(!isGitUrl('/Users/me/code/app'));
  assert.ok(!isGitUrl('--upload-pack=evil'));
  assert.equal(repoName('https://github.com/humanharness/moga.git'), 'moga');
  assert.equal(repoName('git@github.com:a/tobs-web'), 'tobs-web');
  await assert.rejects(run('link_codebase', { url: 'file:///etc' }), /not a Git remote/);
});

test('a website kept for its look: named by its host, listed, @-mentioned with its pictures and values', async () => {
  const { checkSiteUrl, saveSite, siteName } = await import('../ops/sites.ts');
  assert.throws(() => checkSiteUrl('file:///etc/passwd'), /only http/);
  assert.throws(() => checkSiteUrl('not a url'), /not a web address/);
  assert.equal(siteName('https://www.tobs.dev/zh', []), 'tobs-dev');
  assert.equal(siteName('https://tobs.dev', ['tobs-dev']), 'tobs-dev-2');
  // what add_site keeps after the renderer opened the page
  const dir = path.join(ctx.project.dir, 'sites', 'tobs-dev');
  fs.mkdirSync(dir, { recursive: true });
  saveSite(ctx.project.dir, 'tobs-dev', {
    url: 'https://tobs.dev/',
    title: 'Tobs',
    shots: { light: path.join(dir, 'light.png'), dark: path.join(dir, 'dark.png') },
    sections: [{ shot: path.join(dir, 'section-1.png'), heading: '持久身份', text: '每个 Bot 有自己的名字', y: 900, w: 1440, h: 600 }],
    style: {
      description: '',
      colors: [{ color: 'rgb(246, 231, 193)', share: 1, as: 'background' }],
      vars: { '--accent': '#3b5bdb', '--px': '4px' },
      darkVars: { '--accent': '#8c9eff', '--px': '4px' },
      fonts: [{ family: 'Fusion Pixel', share: 0.8 }],
      radii: [{ radius: '0px 0px', count: 3 }],
      headings: ['托布 Tobs'],
      buttons: ['复制提示词安装桌面端'],
    },
  });
  assert.deepEqual(
    (await run('list_sites', {})).map((w: { name: string; shots: Record<string, string> }) => [w.name, w.shots.light]),
    [['tobs-dev', 'sites/tobs-dev/light.png']],
  );
  const lib = await run('browse', { kind: ['site'] });
  assert.equal(lib.items[0].detail, '网站 · https://tobs.dev/');
  const words = ctx.chats.compose(ctx.chats.create('deepseek'), {
    id: 'm3',
    role: 'user',
    text: '照这个官网的风格做个宣传片',
    at: '',
    refs: [{ kind: 'site', id: 'tobs-dev' }],
  });
  assert.match(words, /<mention kind="site" name="tobs-dev" url="https:\/\/tobs.dev\/" title="Tobs">/);
  assert.match(words, /<picture theme="light" path="[^"]+sites[\\/]tobs-dev[\\/]light.png" src="\/sites\/tobs-dev\/light.png" w="1440" h="900"\/>/);
  assert.match(words, /<section src="\/sites\/tobs-dev\/section-1.png" y="900" w="1440" h="600" heading="持久身份">每个 Bot 有自己的名字<\/section>/);
  // a site @-mentioned with no skill asks for its promo
  assert.match(words, /^<skill name="site-promo">/);
  assert.match(words, /background rgb\(246, 231, 193\) 100%/);
  assert.match(words, /\{site\.tobs-dev\.accent\} #3b5bdb \/ dark #8c9eff/);
  // its colours are tokens of the project, light and dark; a { light, dark } object is caught, not dropped silently
  const tok = await run('list_tokens', { type: 'color' });
  const accent = tok.find((t: { ref: string }) => t.ref === '{site.tobs-dev.accent}');
  assert.deepEqual([accent.value, accent.dark], ['#3b5bdb', '#8c9eff']);
  assert.ok(!tok.some((t: { ref: string }) => t.ref === '{site.tobs-dev.px}'));
  assert.match(words, /Fusion Pixel 80%/);
  // with the page's own elements kept, the film is built from them: the pictures are only to look at
  saveSite(ctx.project.dir, 'tobs-dev', {
    url: 'https://tobs.dev/',
    title: 'Tobs',
    shots: { light: path.join(dir, 'light.png') },
    parts: [
      {
        heading: 'Tobs',
        text: '一支 Bot 团队',
        x: 24,
        y: 97,
        w: 1392,
        h: 493,
        html: '/sites/tobs-dev/html/part-1.html',
        elements: [{ kind: 'button', text: '复制提示词安装桌面端', x: 536, y: 268, w: 320, h: 75, html: '/sites/tobs-dev/html/part-1-1.html' }],
      },
    ],
    fonts: '/sites/tobs-dev/fonts.css',
    style: { description: '', colors: [], vars: {}, fonts: [{ family: 'Fusion Pixel', share: 1 }], radii: [], headings: [], buttons: [] },
  });
  const live = ctx.chats.compose(ctx.chats.create('deepseek'), { id: 'm4', role: 'user', text: '宣传片', at: '', refs: [{ kind: 'site', id: 'tobs-dev' }] });
  assert.match(live, /<picture theme="light" path="[^"]+light.png" w="1440" h="900"\/>/);
  assert.match(live, /<part html="\/sites\/tobs-dev\/html\/part-1.html" w="1392" h="493" heading="Tobs">一支 Bot 团队/);
  assert.match(live, /<element kind="button" html="\/sites\/tobs-dev\/html\/part-1-1.html" x="536" y="268" w="320" h="75">复制提示词安装桌面端<\/element>/);
  assert.match(live, /<fonts loaded="true">Fusion Pixel 100%/);
  await run('delete_site', { name: 'tobs-dev' });
  assert.ok(!fs.existsSync(dir));
});
