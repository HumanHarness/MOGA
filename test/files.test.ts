// The engines MOGA runs itself read, write and edit files with their own tools, and ask before anything else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allowedAlone, fileTools, globRegex, grepRegex, joinTools } from '../agent/files.ts';
import type { Tools } from '../agent/api-chat.ts';
import type { TurnInput } from '../agent/turn.ts';

const project = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-files-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{ "name": "demo" }\n');
  return dir;
};
const input = (projectDir: string, more: Partial<TurnInput> = {}): TurnInput => ({
  system: '',
  prompt: '',
  conversation: 'c',
  projectDir,
  repo: process.cwd(),
  ...more,
});

test('reads and changes in the project go ahead; commands and other places ask', () => {
  const p = '/work/demo';
  assert.equal(allowedAlone('read', { path: 'moga.json' }, p), true);
  assert.equal(allowedAlone('edit', { path: 'compositions/a.json' }, p), true);
  assert.equal(allowedAlone('write', { path: '/work/demo/assets/x.json' }, p), true);
  assert.equal(allowedAlone('ls', {}, p), true);
  assert.equal(allowedAlone('write', { path: '../other/x' }, p), false);
  assert.equal(allowedAlone('read', { path: '/etc/passwd' }, p), false);
  // a linked codebase is readable, never writable on its own
  assert.equal(allowedAlone('read', { path: '/code/app/tokens.css' }, p, ['/code/app']), true);
  assert.equal(allowedAlone('edit', { path: '/code/app/tokens.css' }, p, ['/code/app']), false);
  // a command that only reads in the project goes ahead; one that writes, deletes or leaves the project asks
  assert.equal(allowedAlone('bash', { command: 'ls' }, p), true);
  assert.equal(allowedAlone('bash', { command: "find . -type f \\( -iname '*.mp3' -o -iname '*.wav' \\) | head -50; echo ---; ls" }, p), true);
  assert.equal(allowedAlone('bash', { command: 'grep -rn "title" compositions | wc -l' }, p), true);
  assert.equal(allowedAlone('bash', { command: "echo '--- media ---'; ls -la media 2>/dev/null" }, p), true);
  assert.equal(allowedAlone('bash', { command: 'echo hi > notes.md' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'echo hi 2>/dev/null > notes.md' }, p), false);
  assert.equal(allowedAlone('bash', { command: "sed -i 's/a/b/' TASTE.md" }, p), false);
  assert.equal(allowedAlone('bash', { command: 'find . -name "*.tmp" -delete' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'find . -exec rm {} \\;' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'ls && rm -rf out' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'cat /etc/passwd' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'cat ../other/secret' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'cat ~/.ssh/id_rsa' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'echo $(rm -rf .)' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'ls `rm x`' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'cat $HOME/.ssh/id_rsa' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'ls & rm x' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'rg --pre ./run.sh x' }, p), false);
  assert.equal(allowedAlone('bash', { command: 'tree -o out.txt' }, p), false);
});

test('the tools read, edit and write project files', async () => {
  const dir = project();
  const tools = fileTools(input(dir), { shell: true });
  const names = (await tools.list()).map((t) => t.name);
  assert.deepEqual(names, ['read', 'write', 'edit', 'ls', 'find', 'grep', 'bash']);
  // where there is no shell (the web version) there is no bash
  assert.ok(!(await fileTools(input(dir)).list()).some((t) => t.name === 'bash'));
  const read = await tools.call('read', { path: 'moga.json' });
  assert.ok(read.ok && read.text.includes('"demo"'));
  const edit = await tools.call('edit', { path: 'moga.json', edits: [{ oldText: '"demo"', newText: '"renamed"' }] });
  assert.ok(edit.ok, edit.text);
  assert.match(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'), /"renamed"/);
  assert.ok((await tools.call('write', { path: 'notes/a.md', content: 'hi' })).ok);
  assert.equal(fs.readFileSync(path.join(dir, 'notes/a.md'), 'utf8'), 'hi');
  // an edit whose text is not there, or not unique, changes nothing
  const twice = await tools.call('edit', { path: 'notes/a.md', edits: [{ oldText: 'nope', newText: 'x' }] });
  assert.equal(twice.ok, false);
  assert.match(twice.text, /not found/);
  assert.equal((await tools.call('ls', {})).text, 'history/\nmoga.json\nnotes/');
  assert.equal((await tools.call('find', { pattern: '**/*.md' })).text, 'notes/a.md');
  assert.equal((await tools.call('grep', { pattern: 'RENAMED', ignoreCase: true })).text, 'moga.json:1: { "name": "renamed" }');
  const long = Array.from({ length: 3000 }, (_, n) => `line ${n + 1}`).join('\n');
  await tools.call('write', { path: 'long.txt', content: long });
  const page = await tools.call('read', { path: 'long.txt', offset: 2999 });
  assert.match(page.text, /2999\tline 2999\n\s+3000\tline 3000$/);
  assert.match((await tools.call('read', { path: 'long.txt' })).text, /read on with offset 2001\]$/);
});

test('globs match the way people write them', () => {
  assert.ok(globRegex('**/*.json').test('moga.json'));
  assert.ok(globRegex('**/*.json').test('compositions/a.json'));
  assert.ok(!globRegex('*.json').test('compositions/a.json'));
  assert.ok(globRegex('assets/*.{png,jpg}').test('assets/x.jpg'));
});

test('a command runs only when the person says yes', async () => {
  const dir = project();
  const denied = await fileTools(input(dir), { shell: true }).call('bash', { command: 'touch ran' });
  assert.equal(denied.ok, false);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  const asked: string[] = [];
  const yes = fileTools(input(dir, { ask: async (a) => (asked.push(a.title ?? ''), true) }), { shell: true });
  const r = await yes.call('bash', { command: 'touch ran && echo done' });
  assert.ok(r.ok && r.text.includes('done'), r.text);
  assert.deepEqual(asked, ['bash: touch ran && echo done']);
  assert.ok(fs.existsSync(path.join(dir, 'ran')));
});

test('joined tools send each call to its owner, MOGA first on a name clash', async () => {
  const fake = (names: string[], who: string): Tools => ({
    list: async () => names.map((name) => ({ name, inputSchema: {} })),
    call: async (name) => ({ ok: true, text: `${who}:${name}` }),
    close() {},
  });
  const both = joinTools(fake(['lint', 'read'], 'moga'), fake(['read', 'bash'], 'pi'));
  assert.deepEqual(
    (await both.list()).map((t) => t.name),
    ['lint', 'read', 'bash'],
  );
  assert.equal((await both.call('read', {})).text, 'moga:read');
  assert.equal((await both.call('bash', {})).text, 'pi:bash');
});

test('~ in a path is the home folder', async () => {
  const dir = project();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  fs.writeFileSync(path.join(home, 'note.txt'), 'hi\n');
  const prev = process.env.HOME;
  process.env.HOME = home;
  try {
    assert.equal(allowedAlone('read', { path: '~/note.txt' }, dir, [home]), true);
    const tools = fileTools(input(dir, { dirs: [home] }));
    const r = await tools.call('read', { path: '~/note.txt' });
    assert.equal(r.ok, true);
    assert.match(r.text, /hi/);
  } finally {
    process.env.HOME = prev;
  }
});

test('grep takes the PCRE spellings models write', () => {
  assert.ok(grepRegex('[\\x{4e00}-\\x{9fff}]', false, false).test('闪白'));
  assert.ok(grepRegex('(?i)TODO', false, false).test('a todo'));
  assert.ok(grepRegex('a.b', true, false).test('xa.b') && !grepRegex('a.b', true, false).test('axb'));
  assert.throws(() => grepRegex('(', false, false));
});

test("a write in the project waits for the project's lock, as MOGA's own changes do", async () => {
  const { exclusiveDir } = await import('../ops/history.ts');
  const dir = project();
  const tools = fileTools(input(dir));
  const order: string[] = [];
  const held = exclusiveDir(dir, async () => {
    await new Promise((ok) => setTimeout(ok, 200));
    order.push('change');
  });
  await new Promise((ok) => setTimeout(ok, 20));
  const r = await tools.call('write', { path: 'notes.md', content: 'hi' });
  order.push('write');
  await held;
  assert.equal(r.ok, true);
  assert.deepEqual(order, ['change', 'write']);
  assert.equal(fs.readFileSync(path.join(dir, 'notes.md'), 'utf8'), 'hi');
});

test('a MOGA home file is replaced whole, never left half written', async () => {
  const { writeFileAtomic } = await import('../ops/write-atomic.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-atomic-'));
  const f = path.join(dir, 'settings.json');
  writeFileAtomic(f, '{"a":1}');
  writeFileAtomic(f, '{"a":2}', { mode: 0o600 });
  assert.equal(fs.readFileSync(f, 'utf8'), '{"a":2}');
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('a command that may write waits for the project lock; one that only reads does not', async () => {
  const { exclusiveDir } = await import('../ops/history.ts');
  const dir = project();
  // the person allows the command that writes (it asks first)
  const tools = fileTools(input(dir, { ask: async () => true }), { shell: true });
  const order: string[] = [];
  const held = exclusiveDir(dir, async () => {
    await new Promise((ok) => setTimeout(ok, 300));
    order.push('change');
  });
  await new Promise((ok) => setTimeout(ok, 20));
  const [read, write] = await Promise.all([
    tools.call('bash', { command: 'ls' }).then((r) => (order.push('read'), r)),
    tools.call('bash', { command: 'echo hi > note.txt' }).then((r) => (order.push('write'), r)),
  ]);
  await held;
  assert.equal(read.ok, true, read.text);
  assert.equal(write.ok, true, write.text);
  assert.deepEqual(order, ['read', 'change', 'write']);
});
