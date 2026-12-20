import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { Local } from '../../web/src/local-copy.ts';
import { leaveGuard } from '../../web/src/leave-guard.ts';

process.env.MOGA_FILE_MANAGER = process.env.MOGA_NSH_HOOK = 'off';
const project = '/moga/project';
const file = project + '/compositions/ack.tsx';
const history = project + '/history/commits.jsonl';
const read = name => readFileSync(new URL('../../web/src/' + name + '.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
function part(name, start, end) {
  const src = read(name);
  const a = src.indexOf(start), b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return src.slice(a, b).replaceAll('export ', '');
}

// Execute the checkout's mirror, queue, retry policy, Web Lock request and writer.
// Replace only their surroundings. No browser, timers, dependencies or real project.
const source = [
  part('tabs', 'export function alone', '\n}'+ '\n').trimEnd() + '\n}',
  part('store', 'async function writeOpfs', '/** Writes a small file'),
  part('store', 'export function flush()', 'export const hubSession'),
  part('store', 'function flushOnce()', '/** What the tab does'),
  part('store', 'function failed(', '/** Starts over'),
  part('moga', 'function changed()', 'export function onChange'),
  'return { flush, changed, resumeMirror, parked, failures, broken: () => writerBroken }',
].join('\n');
function tab({ worker = false, guarded = false } = {}) {
  const local = new Local(), touched = new Set(), memory = new Map(), disk = new Map(), trace = [];
  const gates = [], errors = [];
  let lock = Promise.resolve(), active = 0, closing, committed = false;
  const page = leaveGuard({ on: (_, fn) => closing = fn, store: {} });
  local.onChange(page.hear);
  local.started();
  const navigator = { locks: { request(key, fn) {
    assert.equal(key, 'moga-opfs');
    trace.push('request');
    const next = lock.then(async () => {
      assert.equal(++active, 1);
      trace.push('acquire');
      try { return await fn(); } finally { active--; trace.push('release'); }
    });
    lock = next.catch(() => {});
    return next;
  } } };
  async function persist(rel, bytes) {
    trace.push('writing ' + rel);
    const gate = gates.shift();
    if (gate) { gate.enter.resolve(); await gate.exit.promise; }
    if (errors.length) throw new DOMException('refused', errors.shift());
    disk.set('/moga/' + rel, bytes.toString());
    trace.push('stored ' + rel);
  }
  const deps = {
    local, navigator, touched, ROOT: '/moga', OPFS_DIR: 'moga', canCreateWritable: !worker,
    listeners: new Set(), waiting: () => touched.size > 0, console: { warn() {} },
    opfs: async () => ({}), known: () => [], sentinel: { idle: () => false, look: () => 'kept', due: () => false },
    fs: { existsSync: p => memory.has(p), statSync: () => ({ isDirectory: () => false }), readFileSync: p => memory.get(p) },
    hubSession: () => false, agreed: () => undefined, merges: () => true, ownOnly: () => false,
    readOpfs: async () => null, remember() {}, tell() {}, BAKED: /never/, IN_STORAGE: Infinity,
    removeOpfs: async (_, rel) => disk.delete('/moga/' + rel),
    dirFor: async (_, rel) => ({ name: rel, dir: { getFileHandle: async () => ({ createWritable: async () => {
      let buf;
      return { write: async b => buf = b, close: () => persist(rel, buf) };
    } }) } }),
    writeInWorker: (path, data) => persist(path.slice(5), data),
  };
  const api = Function(...Object.keys(deps), 'let writerBroken=false, look=false;\n' + stripTypeScriptTypes('function build(){' + source + '}') + ' return build()')(...Object.values(deps));
  function write(path, value) {
    if (value === null) memory.delete(path);
    else memory.set(path, Buffer.from(value));
    touched.add(path);
    local.writing(true);
  }
  // Model the outer transport boundary. Never await inside the project lock.
  async function answer(mutates, run) {
    const result = await run();
    if (guarded && mutates) {
      await api.flush();
      if (api.broken() || local.unsaved()) return 'unconfirmed';
    }
    trace.push('ok');
    return result;
  }
  function edit(value, nested = false) {
    return answer(true, () => {
      trace.push('begin');
      write(file, value);
      if (nested) api.changed();
      write(history, value);
      committed = true;
      trace.push('commit', 'unlock');
      api.changed();
      return 'ok';
    });
  }
  return { ...api, edit, answer, local, disk, errors, trace, write, touched,
    pause() {
      const gate = { enter: Promise.withResolvers(), exit: Promise.withResolvers() };
      gates.push(gate);
      return { entered: gate.enter.promise, release: gate.exit.resolve };
    },
    close() {
      assert.ok(committed);
      let warned = false;
      closing({ preventDefault: () => warned = true });
      trace.push('close');
      return { warned, reopened: new Map(disk) };
    },
  };
}

test('current reply can precede OPFS close even while status says stored', async () => {
  const t = tab(), g = t.pause();
  assert.equal(await t.edit('A'), 'ok');
  await g.entered;
  assert.equal(t.local.copy(project).state, 'stored');
  const end = t.close();
  assert.ok(end.warned);
  assert.equal(end.reopened.has(file), false);
  console.log(t.trace.join(' -> '));
  g.release();
  await t.flush();
});

test('outer acknowledgement waits for both files across a nested change and an older mirror', async () => {
  const t = tab({ guarded: true }), old = t.pause(), next = t.pause();
  t.write(file, 'old');
  const first = t.flush();
  await old.entered;
  const reply = t.edit('B', true);
  old.release();
  await first;
  await next.entered;
  assert.equal(t.trace.includes('ok'), false);
  next.release();
  assert.equal(await reply, 'ok');
  const end = t.close();
  assert.equal(end.warned, false);
  for (const p of [file, history]) assert.equal(end.reopened.get(p), 'B');
  console.log(t.trace.join(' -> '));
});

test('quota refusal parks after three attempts, resume writes latest bytes', async () => {
  const t = tab({ guarded: true });
  t.errors.push(...Array(6).fill('QuotaExceededError'));
  assert.equal(await t.edit('C'), 'unconfirmed');
  await t.flush();
  assert.ok(t.parked.has(file));
  assert.equal(t.local.copy(project).state, 'unsaved');
  assert.ok(t.close().warned);
  t.write(file, 'D');
  t.resumeMirror();
  await t.flush();
  assert.equal(t.disk.get(file), 'D');
  assert.equal(t.local.unsaved(), false);
});

test('worker failure currently clears guard without storing either file', async () => {
  const t = tab({ worker: true, guarded: true });
  t.errors.push('InvalidStateError');
  assert.equal(await t.edit('E'), 'unconfirmed');
  assert.ok(t.broken());
  assert.equal(t.local.copy(project).state, 'stored');
  assert.equal(t.close().warned, false);
  assert.equal(t.disk.size, 0);
  assert.equal(t.parked.size + t.touched.size, 0);
});


test('overlapping edits cannot acknowledge while the latest bytes are blocked', async () => {
  const t = tab({ guarded: true }), a = t.pause(), b = t.pause();
  const one = t.edit('A');
  await a.entered;
  const two = t.edit('B');
  a.release();
  await b.entered;
  assert.equal(t.trace.includes('ok'), false);
  b.release();
  assert.deepEqual(await Promise.all([one, two]), ['ok', 'ok']);
  for (const p of [file, history]) assert.equal(t.disk.get(p), 'B');
});

test('read replies add no mirror or lock requests while a write waits', async () => {
  const t = tab({ guarded: true }), g = t.pause();
  const edit = t.edit('A');
  await g.entered;
  const requests = () => t.trace.filter(x => x === 'request').length;
  const before = requests();
  for (let i = 0; i < 100; i++) assert.equal(await t.answer(false, () => i), i);
  assert.equal(requests(), before);
  g.release();
  assert.equal(await edit, 'ok');
});

test('transient close failure is retried by the queued pass', async () => {
  const t = tab({ guarded: true });
  t.errors.push('InvalidStateError');
  assert.equal(await t.edit('A'), 'ok');
  assert.equal(t.disk.get(file), 'A');
  assert.equal(t.failures.size, 0);
});

test('memory-only mode never confirms', async () => {
  const t = tab({ guarded: true });
  t.local.memory = 'NotAllowedError';
  assert.equal(await t.edit('A'), 'unconfirmed');
  assert.ok(t.close().warned);
});

test('one file can be durable while the history write still waits', async () => {
  const t = tab({ guarded: true }), f = t.pause(), h = t.pause();
  const reply = t.edit('A');
  await f.entered;
  f.release();
  await h.entered;
  assert.equal(t.disk.get(file), 'A');
  assert.equal(t.disk.has(history), false);
  assert.equal(t.trace.includes('ok'), false);
  h.release();
  assert.equal(await reply, 'ok');
});

test('writes-only outer new_project waits once after its nested mutation', async () => {
  const t = tab({ guarded: true }), g = t.pause();
  const reply = t.answer(true, async () => {
    t.write(project + '/moga.json', '{}');
    await Promise.resolve();
    t.write(file, 'main');
    t.changed();
    return 'created';
  });
  await g.entered;
  assert.equal(t.trace.includes('ok'), false);
  g.release();
  assert.equal(await reply, 'created');
  assert.equal(t.disk.get(file), 'main');
  assert.equal(t.disk.get(project + '/moga.json'), '{}');
});
