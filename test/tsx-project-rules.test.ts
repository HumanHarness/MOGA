import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createContext } from '../ops/context.ts';
import { tracked } from '../ops/history.ts';
import { registry } from '../ops/registry.ts';
import { compileNote } from '../ops/open-chats.ts';
import { affectedCompositions, changedRules } from '../ops/tsx-rules.ts';
import { touch, lintReport, type Touched } from '../agent/endlint.ts';
import os from 'node:os';
import type { Lint } from '../core/chat-rpc.ts';
import type { ItemText } from '../core/edit-rpc.ts';

const body = '<Text id="title" text="Hello" size={30} x={50} y={50}/><Rect id="a" w={40} h={40} x={80} y={80}/><Rect id="b" w={20} h={20} x={80} y={80}/>';
const rule = { id: 'type-floor', tag: 'Text', attr: 'size', min: 40, severity: 'error' };
async function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-rules-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{}');
  fs.mkdirSync(path.join(dir, 'compositions'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctx = createContext(dir);

  const write = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text);
  const source = (name: string, children: string) =>
    'export default (<Composition id="' + name + '" width={320} height={180} fps={30} duration={2}>' + children + '</Composition>);';
  for (const n of ['one', 'two']) write('compositions/' + n + '.tsx', source(n, body));
  fs.mkdirSync(path.join(dir, 'lint'), { recursive: true });
  const rules = (...rules: object[]) => write('lint/rules.json', JSON.stringify({ rules }));
  const lint = (composition = 'one', render = false) => registry.run('lint', { composition, render }, ctx) as Promise<Lint>;
  return { dir, write, source, rules, lint };
}
test('project bounds apply across compositions, support exceptions and report resolved keys', async (t) => {
  const { dir, write, source, rules, lint } = await fixture(t);
  rules(rule);
  assert.ok(tracked(createContext(dir).project).includes('lint/rules.json'));
  for (const n of ['one', 'two']) assert.equal((await lint(n)).errors, 1);
  rules({ ...rule, overrides: { two: { min: 28 } } });
  assert.equal((await lint('two')).errors, 0);
  assert.equal((await lint('one')).errors, 1);
  rules({ ...rule, except: { two: 'Small print in the credits' } });
  assert.equal((await lint('two')).errors, 0);
  const rel = 'compositions/one.tsx';
  const original = source('one', body);
  assert.match(await compileNote(dir, rel), /project\/type-floor title/);
  write(rel, original.replace('size={30}', 'size={41}'));
  assert.match(await compileNote(dir, rel, original), /Resolved: project\/type-floor title/);
  const keyed = original.replace('size={30}', 'size={[{at:0,value:50},{at:1,value:28}]}');
  write(rel, keyed);
  const hit = (await lint()).issues.find((i) => i.rule === 'project/type-floor');
  assert.equal(hit?.localTime, 1);
  assert.match(await changedRules(dir, ['lint/rules.json']), /one.tsx/);
  rules({ ...rule, except: { two: '' } });
  assert.match(await changedRules(dir, ['lint/rules.json']), /rules.json/);
  assert.ok((await lint()).issues.some((i) => i.rule === 'project/config'));
  rules(rule, rule);
  assert.match((await lint()).issues.at(-1)!.message, /Duplicate/);
});
test('frame-bound checks are pending until sampled, and dependencies are rechecked', async (t) => {
  const { dir, rules, lint, write, source } = await fixture(t);
  rules({ id: 'separate', pair: ['a', 'b'], at: [0.5], max: 100, severity: 'error' });
  assert.equal((await lint()).reviews, 1);
  const full = await lint('one', true);
  assert.ok(
    full.issues.some((i) => i.rule === 'project/separate' && i.t === 0.5 && i.severity === 'error'),
    JSON.stringify(full),
  );
  write('compositions/two.tsx', 'import One from "./one.tsx";\n' + source('two', '<One id="nested"/>'));
  assert.deepEqual(affectedCompositions(dir, ['compositions/one.tsx']).sort(), ['compositions/one.tsx', 'compositions/two.tsx']);
});
test('file and operation edits cover their actual compositions, failed lint is never success', async () => {
  const touched: Touched = new Map();
  for (const name of ['cut', 'split_element', 'slip_elements', 'separate_audio', 'nest_elements', 'convert_text', 'bake_control']) {
    assert.equal(touch(touched, name, { composition: 'one', name: 'nested' }), true, name);
  }
  assert.equal(touch(touched, 'bake_control', { path: 'compositions/other.tsx' }), true);
  assert.deepEqual([...touched.keys()].sort(), ['nested', 'one', 'other']);
  const batch: Touched = new Map();
  assert.ok(
    touch(
      batch,
      'run',
      {
        calls: [
          { name: 'split_element', input: { composition: 'one' } },
          { name: 'cut', input: { composition: 'two' } },
        ],
      },
      (file) => (file === 'compositions/one.tsx' ? ['parent'] : []),
    ),
  );
  assert.deepEqual([...batch.keys()].sort(), ['one', 'parent', 'two']);
  assert.ok(touch(batch, 'write', { path: 'lint/rules.json' }, () => ['other']));
  assert.ok(batch.has('other'));
  assert.match(
    await lintReport(async () => {
      throw Error('unavailable');
    }, touched),
    /unavailable/,
  );
});

test("a document tab reads a person's rule as a page, an older project's rule as its code, and a skill", async (t) => {
  const { dir, write } = await fixture(t);
  const ctx = createContext(dir);
  const read = (kind: string, name: string) => registry.run('read_item', { kind, name }, ctx) as Promise<ItemText>;
  await registry.run(
    'accept_rule',
    { rule: { id: 'calm-cards', feature: 'color.chroma', max: 0.05, where: { type: 'rect' }, because: 'Keep cards calm' } },
    ctx,
  );
  const page = await read('rule', 'calm-cards');
  assert.equal(page.format, 'markdown');
  assert.match(page.text, /^# calm-cards\n\nKeep cards calm/);
  assert.match(page.text, /`color\.chroma`/);

  write('lint/nothing.ts', "export default { description: 'Checks nothing', check() { return []; } };\n");
  const code = await read('rule', 'nothing');
  assert.deepEqual([code.format, code.language, code.path], ['code', 'typescript', 'lint/nothing.ts']);
  await registry.run('delete_lint_rule', { id: 'nothing' }, ctx);
  await assert.rejects(read('rule', 'nothing'), /no rule/);

  const skill = await read('skill', 'rule');
  assert.equal(skill.format, 'markdown');
  assert.match(skill.text, /lint\/rules\.json/);
  await assert.rejects(read('skill', 'no-such-skill'), /no skill/);
});
