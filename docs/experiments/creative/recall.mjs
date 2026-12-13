// Drive the real CLI and MCP in a disposable copy. The study owns the snapshots.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { judge, read } from './feedback/judgement.mts';
import { input } from './feedback/example.mjs';

const root = resolve(import.meta.dirname, '../../..');
const scratch = mkdtempDisposableSync(join(tmpdir(), 'moga-judgement-'));
const file = 'compositions/layers.tsx';
const project = join(scratch.path, 'project');
const run = (args, stdin) =>
  execFileSync(process.execPath, ['cli/moga.ts', ...args, '--project', project], {
    cwd: root,
    env: { ...process.env, MOGA_HOME: join(scratch.path, 'home'), MOGA_ANALYTICS: '0' },
    encoding: 'utf8',
    input: stdin,
  });
const calls = [
  { id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'recall', version: '1' } } },
  { method: 'notifications/initialized' },
  { id: 2, method: 'tools/call', params: { name: 'read_tsx', arguments: { path: file } } },
];
const history = new Map();
const snapshots = new Map();
function capture(expected) {
  const response = run(['mcp'], calls.map((c) => JSON.stringify({ jsonrpc: '2.0', ...c })).join('\n') + '\n');
  const result = response
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .find((r) => r.id === 2).result;
  assert.ok(!result.isError);
  const { text, tree } = JSON.parse(result.content[0].text);
  assert.equal(text, readFileSync(join(project, file), 'utf8'));
  const line = tree.root[0].children.find((e) => e.id === 'dots').children.find((e) => e.id === 'line');
  assert.equal(line.attrs.gap, '{' + expected + '}');
  const key = createHash('sha256').update(text).digest('hex');
  history.set(key, { elements: new Map([['layers/dots/line', expected]]) });
  snapshots.set(key, text);
  return key;
}
function edit(gap) {
  run(['set_tsx_attr', file, 'layers/dots/line', 'gap', '--value', '{' + gap + '}', '--json']);
  return capture(gap);
}
try {
  mkdirSync(join(project, 'compositions'), { recursive: true });
  copyFileSync(join(root, 'examples/tobs/moga.json'), join(project, 'moga.json'));
  copyFileSync(join(root, 'engine/fixture/source/layers.tsx'), join(project, file));
  const before = capture(16);
  const after = edit(32);
  const judgement = judge(history, {
    ...input,
    before,
    after,
    target: { composition: 'layers', element: 'dots/line', t: 1.2 },
    reason: 'The dot and its label have enough space.',
  });
  const current = edit(20);
  const view = read(history, judgement, current, current);
  assert.equal(view.current.value, 20);
  assert.equal(view.after.value, 32);
  assert.notEqual(view.judgedVersion, view.adopted);
  assert.match(snapshots.get(view.judgedVersion), /<Row id="line" gap=\{32\}/);
  console.log('PASS: CLI → MCP, saved gap 32, current gap 20. Reviewed source SHA-256', view.judgedVersion);
} finally {
  scratch.remove();
}
