// Rule files: TASTE.md and rules/*.md, which people write and edit. Operations read, write and delete them, the library
// lists them, history keeps them, and the agent is told about them.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const dir = tmpProject();
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

test("the file editor is the Studio's: not an MCP tool or a CLI command", () => {
  for (const n of ['list_rule_files', 'read_rule_file', 'write_rule_file', 'delete_rule_file'])
    assert.equal(registry.operations.find((o) => o.name === n)?.studioOnly, true);
});

test('a rule file is written, listed, read, browsed and deleted, and history keeps it', async () => {
  const before = (await run('list_rule_files', {})) as { name: string }[];
  const voice = await run('write_rule_file', { name: '品牌口吻', text: '---\ndescription: How we talk\n---\n# 口吻\n\nShort lines, second person.' });
  assert.equal(voice.file, 'rules/品牌口吻.md');
  assert.equal(voice.title, '口吻');
  assert.equal(voice.description, 'How we talk');
  assert.equal(fs.readFileSync(path.join(dir, 'rules/品牌口吻.md'), 'utf8').endsWith('second person.\n'), true);
  const list = (await run('list_rule_files', {})) as { name: string }[];
  assert.equal(list.length, before.length + 1);
  assert.match((await run('read_rule_file', { name: '品牌口吻' })).text, /Short lines/);

  const lib = await run('browse', { kind: ['rule'] });
  assert.ok(lib.items.some((r: { kind: string; name: string }) => r.kind === 'rule' && r.name === '品牌口吻'));

  const log = await run('history', { path: 'rules/品牌口吻.md' });
  assert.ok(log.length >= 1);

  await assert.rejects(run('write_rule_file', { name: '../evil', text: 'x' }), /not a rule file name/);
  await assert.rejects(run('write_rule_file', { name: 'taste', text: 'x' }), /use the name TASTE/);

  await run('delete_rule_file', { name: '品牌口吻' });
  assert.equal(fs.existsSync(path.join(dir, 'rules/品牌口吻.md')), false);
  await assert.rejects(run('read_rule_file', { name: '品牌口吻' }), /not found/);
});

test('TASTE.md is the rule file TASTE, and saving it says what the taste ignored', async () => {
  const saved = await run('write_rule_file', { name: 'TASTE', text: '---\nextends: m3-expressive\nmaxHold: soon\n---\n# Calm\n\nNothing bounces.' });
  assert.equal(saved.file, 'TASTE.md');
  assert.ok(saved.diagnostics.some((d: string) => /maxHold/.test(d)));
  assert.equal((await run('taste', {})).prose.project, '# Calm\n\nNothing bounces.');
});

test('a Markdown file without skill front matter comes in as a rule file', async () => {
  const b64 = (s: string) => Buffer.from(s).toString('base64');
  assert.deepEqual(await run('import_file', { name: 'copy-rules.md', data: b64('# Copy\n\nNo exclamation marks.') }), {
    kind: 'rule',
    name: 'copy-rules',
    path: 'rules/copy-rules.md',
  });
  await assert.rejects(run('import_file', { name: 'copy-rules.md', data: b64('again') }), /exists already/);
  assert.equal((await run('import_file', { name: 'calm.md', data: b64('---\nname: calm\ndescription: Calm it down\n---\nSlower.') })).kind, 'skill');
});

test('the agent gets the rule files in its instructions, and an @ of one carries its text', async () => {
  await run('write_rule_file', { name: 'never', text: '# Never show\n\nCompetitor logos.' });
  const c = ctx.chats.create('claude');
  assert.match(ctx.chats.system(c), /<rules>\n[\s\S]*### Never show \(rules\/never\.md\)\n\n# Never show\n\nCompetitor logos\./);
  const words = ctx.chats.compose(c, { id: 'm', role: 'user', text: 'go', at: '', refs: [{ kind: 'rule', id: 'never' }] });
  assert.match(words, /<mention kind="rule" name="never" file="rules\/never.md"[^>]*>\n# Never show/);
});
