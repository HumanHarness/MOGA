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

test('code_files finds files the way @ does: the look first, fuzzy letters too', async () => {
  const all = await run('code_files', {});
  assert.equal(all[0].path, 'src/theme/tokens.ts');
  assert.equal(all[0].role, 'tokens');
  assert.deepEqual(
    all.slice(1, 3).map((f: { path: string }) => f.path),
    ['src/components/Button.tsx', 'src/components/ChatList.tsx'],
  );
  assert.equal((await run('code_files', { q: 'btn' }))[0].path, 'src/components/Button.tsx');
  assert.equal((await run('code_files', { q: 'components chat' }))[0].path, 'src/components/ChatList.tsx');
  assert.deepEqual(
    (await run('code_files', { role: 'style' })).map((f: { path: string }) => f.path),
    ['src/styles/app.css'],
  );
});

test('read_code reads a file and stays inside its codebase', async () => {
  const r = await run('read_code', { file: 'tobs-web/src/components/Button.tsx', from: 2, to: 2 });
  assert.equal(r.text, '  return <button className="rounded-full">Send</button>;\n');
  assert.equal(r.lines, 4);
  assert.equal(r.role, 'component');
  await assert.rejects(run('read_code', { file: 'tobs-web/../../etc/passwd' }), /outside/);
  await assert.rejects(run('read_code', { file: 'nope/a.ts' }), /no codebase/);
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
  assert.match(words, /<mention kind="code" file="tobs-web\/src\/components\/Button.tsx" path="[^"]+Button.tsx" role="component" lines="4">/);
  assert.match(words, /rounded-full/);
  assert.match(words, /<mention kind="codebase" name="tobs-web"[^>]*>\n {2}<tokens file="tobs-web\/src\/theme\/tokens.ts"\/>/);
  assert.match(ctx.chats.system(chat), /product's own source is linked \(tobs-web at /);
});

test('unlinking leaves the folder alone', async () => {
  assert.deepEqual(await run('unlink_codebase', { name: 'tobs-web' }), { unlinked: 'tobs-web' });
  assert.ok(fs.existsSync(path.join(app, 'src/components/Button.tsx')));
  assert.deepEqual(await run('list_codebases', {}), []);
  assert.doesNotMatch(ctx.chats.system(ctx.chats.create('deepseek')), /product's own source/);
});

test('@ reaches folders too, and a folder mention lists its files', async () => {
  await run('link_codebase', { path: app, name: 'tobs-web' });
  const hits = await run('code_files', { q: 'components' });
  assert.deepEqual(hits[0], { codebase: 'tobs-web', path: 'src/components', role: 'code', bytes: 0, folder: true, files: 2 });
  const words = ctx.chats.compose(ctx.chats.create('deepseek'), {
    id: 'm2',
    role: 'user',
    text: '用这些组件',
    at: '',
    refs: [{ kind: 'code', id: 'tobs-web/src/components' }],
  });
  assert.match(words, /<mention kind="code-folder" folder="tobs-web\/src\/components" path="[^"]+" files="2">/);
  assert.match(words, /<file path="tobs-web\/src\/components\/Button.tsx" role="component"\/>/);
  await run('unlink_codebase', { name: 'tobs-web' });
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
