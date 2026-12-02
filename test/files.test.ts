// The engines MOGA runs itself read, write and edit files with pi's tools, and ask before anything else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allowedAlone, fileTools, joinTools } from '../agent/files.ts';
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
  assert.equal(allowedAlone('bash', { command: 'ls' }, p), false);
});

test('pi tools read, edit and write project files', async () => {
  const dir = project();
  const tools = fileTools(input(dir));
  const names = (await tools.list()).map((t) => t.name);
  for (const n of ['read', 'write', 'edit', 'bash', 'grep', 'find', 'ls']) assert.ok(names.includes(n), n);
  const read = await tools.call('read', { path: 'moga.json' });
  assert.ok(read.ok && read.text.includes('"demo"'));
  const edit = await tools.call('edit', { path: 'moga.json', edits: [{ oldText: '"demo"', newText: '"renamed"' }] });
  assert.ok(edit.ok, edit.text);
  assert.match(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'), /"renamed"/);
  assert.ok((await tools.call('write', { path: 'notes/a.md', content: 'hi' })).ok);
  assert.equal(fs.readFileSync(path.join(dir, 'notes/a.md'), 'utf8'), 'hi');
});

test('a command runs only when the person says yes', async () => {
  const dir = project();
  const denied = await fileTools(input(dir)).call('bash', { command: 'touch ran' });
  assert.equal(denied.ok, false);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  const asked: string[] = [];
  const yes = fileTools(input(dir, { ask: async (a) => (asked.push(a.title ?? ''), true) }));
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
