// The event log (core/log.ts, ops/log-store.ts): every operation is a step with its call, an error gets a reference that
// finds it and the steps around it, secrets and the home folder never reach an export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { clearLog, log, logError, recent, redact, select, withScope, type LoggedError } from '../core/log.ts';
import { keepLogOnDisk, logsDir, prune, queryLog, scrubHome } from '../ops/log-store.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const stop = keepLogOnDisk();
const ctx = { ...createContext(tmpProject()), surface: 'http' as const };

test('an operation is a step: a read in memory only, a failure with a reference on the error and on disk', async () => {
  clearLog();
  await registry.run('list_compositions', {}, ctx);
  const read = recent().find((e) => e.ev === 'op.list_compositions')!;
  assert.equal(read.lvl, 'debug');
  assert.equal(read.surface, 'http');
  assert.match(read.call!, /^c[0-9a-f]{8}$/);

  const err = (await registry.run('get_composition', { name: 'nope' }, ctx).catch((e) => e)) as LoggedError;
  assert.match(err.ref!, /^E-[0-9A-F]{4}$/);
  const { entries } = queryLog({ ref: err.ref });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].ev, 'op.get_composition');
  assert.equal(entries[0].ok, false);
  // on disk, so another process (the command line, an agent) finds it too
  const day = fs.readdirSync(logsDir()).find((f) => f.endsWith('.jsonl'))!;
  assert.ok(fs.readFileSync(path.join(logsDir(), day), 'utf8').includes(err.ref!));
  assert.equal(queryLog({ ref: err.ref, level: 'debug' }).entries.length, 1);
});

test('an error is logged once, however many layers report it', () => {
  clearLog();
  const e = new Error('boom');
  const a = logError('x.one', e);
  const b = logError('x.two', e);
  assert.equal(a, b);
  assert.equal(recent().filter((x) => x.lvl === 'error').length, 1);
});

test('a reference finds every step of the same turn, and of the calls an operation made', async () => {
  clearLog();
  let ref = '';
  await withScope({ chat: 'k1', turn: 't1' }, async () => {
    log('info', 'agent.turn');
    await Promise.resolve();
    log('info', 'agent.tool', { data: { tool: 'set_props' } });
    ref = logError('op.set_props', new Error('bad prop'));
  });
  log('info', 'agent.turn', { turn: 't2' });
  const hit = select(recent(), { ref });
  assert.deepEqual(
    hit.map((e) => e.ev),
    ['agent.turn', 'agent.tool', 'op.set_props'],
  );
  assert.ok(hit.every((e) => e.turn === 't1'));
});

test('secrets by name are hidden and long text is cut', () => {
  const r = redact({ apiKey: 'sk-123', headers: { Authorization: 'Bearer x' }, text: 'a'.repeat(500), n: 3 }) as Record<string, any>;
  assert.equal(r.apiKey, '[redacted]');
  assert.equal(r.headers.Authorization, '[redacted]');
  assert.ok(r.text.length < 200);
  assert.equal(r.n, 3);
});

test('an export names no home folder and lands in the project out/ folder', async () => {
  assert.deepEqual(scrubHome({ p: '/home/vain/x/y', q: ['/home/vain'] }, '/home/vain'), { p: '~/x/y', q: ['~'] });
  const r = (await registry.run(
    'export_logs',
    { version: '0.1.0', entries: [{ t: new Date().toISOString(), lvl: 'info', ev: 'studio.open', src: 'studio' }] },
    ctx,
  )) as {
    path: string;
    url: string;
    counts: { fromApp: number };
  };
  assert.ok(r.path.startsWith(ctx.outDir));
  assert.match(r.url, /^\/files\/logs\/moga-log-.+\.json$/);
  assert.equal(r.counts.fromApp, 1);
  const bundle = JSON.parse(fs.readFileSync(r.path, 'utf8'));
  assert.equal(bundle.moga, '0.1.0');
  assert.ok(bundle.entries.some((e: { ev: string }) => e.ev === 'studio.open'));
});

test('an export carries the agent conversations its steps belong to, with what the model read', async () => {
  const chats = path.join(ctx.project.dir, 'chats');
  fs.mkdirSync(chats, { recursive: true });
  const msgs = [
    { id: 'm1', role: 'user', text: '你好', at: new Date().toISOString() },
    { id: 'm2', role: 'agent', text: '你好！', at: new Date().toISOString(), tools: [{ name: 'ls', input: { path: '.' }, ok: true }], status: 'done' },
  ];
  fs.writeFileSync(path.join(chats, 'ctrace1.json'), JSON.stringify({ id: 'ctrace1', title: '你好', engine: 'deepseek', messages: msgs }));
  const transcript = {
    tools: [{ type: 'function', function: { name: 'ls', parameters: {} } }],
    messages: [
      { role: 'system', content: 'You are the agent inside MOGA' },
      { role: 'user', content: `${os.homedir()}/x <project-now compositions="0">` },
      { role: 'tool', content: 'x'.repeat(9000) },
    ],
  };
  fs.writeFileSync(path.join(chats, 'ctrace1.context'), JSON.stringify({ tokens: 1200, transcript }));
  withScope({ chat: 'ctrace1', turn: 'tt1' }, () => log('info', 'agent.turn', {}));
  const r = (await registry.run('export_logs', {}, ctx)) as { path: string; counts: { conversations?: number } };
  assert.equal(r.counts.conversations, 1);
  const [c] = JSON.parse(fs.readFileSync(r.path, 'utf8')).conversations;
  assert.equal(c.id, 'ctrace1');
  assert.deepEqual(c.messages[1].tools, [{ name: 'ls', input: { path: '.' }, ok: true }]);
  assert.deepEqual(c.model_context.functions, ['ls']);
  assert.equal(c.model_context.messages[0].content, 'You are the agent inside MOGA');
  // no home folder, and a long tool answer is cut
  assert.match(c.model_context.messages[1].content, /^~\/x /);
  assert.match(c.model_context.messages[2].content, /… \(1000 more characters\)$/);
  // named outright, or left out
  const named = (await registry.run('export_logs', { hours: 0, chat: 'ctrace1' }, ctx)) as { counts: { conversations?: number } };
  assert.equal(named.counts.conversations, 1);
  const none = (await registry.run('export_logs', { conversations: false }, ctx)) as { counts: { conversations?: number } };
  assert.equal(none.counts.conversations, undefined);
});

test('inline hands back the file with its contents, for the web app to download', async () => {
  const r = (await registry.run('export_logs', { inline: true }, ctx)) as { path: string; content: string };
  assert.equal(r.content, fs.readFileSync(r.path, 'utf8'));
  assert.equal(((await registry.run('export_logs', {}, ctx)) as { content?: string }).content, undefined);
});

test('a week of days is kept, older ones go', () => {
  fs.mkdirSync(logsDir(), { recursive: true });
  fs.writeFileSync(path.join(logsDir(), 'moga-2020-01-01.jsonl'), '{}\n');
  prune();
  assert.ok(!fs.existsSync(path.join(logsDir(), 'moga-2020-01-01.jsonl')));
  stop();
});

test('a long text logged keeps only its excerpt: the whole text (an imported file in base64) can be freed', () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc') as () => void;
  const used = () => {
    gc();
    return v8.getHeapStatistics().used_heap_size;
  };
  const before = used();
  // made and logged in a call of its own, so no variable here holds it
  const logBig = () =>
    void log('info', 'op.import_file', { data: { input: { name: 'big.wav', data: 'x'.repeat(10) + crypto.randomUUID().repeat(1_500_000) } } });
  logBig();
  // 54 MB of text: once nothing but the log's excerpt holds it, it goes
  assert.ok(used() - before < 10_000_000, `${Math.round((used() - before) / 1e6)} MB still held`);
});
