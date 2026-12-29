import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { backgroundSave, saveBackground } from '../../web/src/background-save.ts';
import { store } from './ack-module.mjs';
import { acknowledgement, captureEdits, outerRun } from '../../web/src/acknowledge.ts';
import { Unconfirmed } from '../../core/unconfirmed.ts';
import { workerWrite } from '../../web/src/worker-write.ts';
import { leaveGuard } from '../../web/src/leave-guard.ts';

process.env.MOGA_FILE_MANAGER = process.env.MOGA_NSH_HOOK = 'off';
beforeEach((t) => t.mock.method(console, 'warn', () => {}));
const project = '/moga/project';
const file = project + '/compositions/ack.tsx';
const history = project + '/history/commits.jsonl';
async function tab({ worker = false, limit } = {}) {
  const written = new Set(),
    touched = new Set(),
    memory = new Map(),
    disk = new Map(), // the files with bytes in storage
    made = new Set(), // the files made there, still empty
    trace = [];
  const gates = [],
    errors = [];
  let lock = Promise.resolve(),
    active = 0,
    closing,
    committed = false;
  const page = leaveGuard({ on: (_, fn) => (closing = fn), store: {} });

  const navigator = {
    locks: {
      request(key, fn) {
        assert.equal(key, 'moga-opfs');
        trace.push('request');
        const next = lock.then(async () => {
          assert.equal(++active, 1);
          trace.push('acquire');
          try {
            return await fn();
          } finally {
            active--;
            trace.push('release');
          }
        });
        lock = next.catch(() => {});
        return next;
      },
    },
  };
  async function persist(rel, bytes) {
    trace.push('writing ' + rel);
    const gate = gates.shift();
    if (gate) {
      gate.enter.resolve();
      await gate.exit.promise;
    }
    if (errors.length) throw new DOMException('refused', errors.shift());
    disk.set('/moga/' + rel, bytes.toString());
    made.delete('/moga/' + rel);
    trace.push('stored ' + rel);
  }
  const dir = (prefix) => ({
    getDirectoryHandle: (name) => dir(prefix + name + '/'),
    removeEntry: async (name) => {
      const path = '/' + prefix + name;
      for (const files of [disk, made]) for (const p of files.keys()) if (p === path || p.startsWith(path + '/')) files.delete(p);
    },
    // as a browser's: a file that is not there is refused, and one made is there, empty, until it is written
    getFileHandle: async (name, { create = false } = {}) => {
      const path = '/' + prefix + name;
      if (!disk.has(path) && !made.has(path)) {
        if (!create) throw new DOMException('no such file', 'NotFoundError');
        made.add(path);
      }
      return {
        createWritable: async () => {
          let buf;
          return { write: async (b) => (buf = b), close: () => persist((prefix + name).slice(5), buf) };
        },
      };
    },
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { ...navigator, storage: { getDirectory: async () => dir('') } } });
  globalThis.FileSystemFileHandle = worker
    ? undefined
    : class {
        createWritable() {}
      };
  globalThis.Worker = class {
    terminate() {
      trace.push('terminate');
    }
    postMessage({ id, path, data }) {
      persist(path.slice(5), data).then(
        () => this.onmessage({ data: { id } }),
        (e) => this.onmessage({ data: { id, error: e.name, quota: e.name === 'QuotaExceededError' } }),
      );
    }
  };
  const api = await store({
    written,
    touched,
    remember: (p) => trace.push('remember ' + p),
    tell: (ps) => trace.push(...ps.map((p) => 'tell ' + p)),
    fs: {
      existsSync: (p) => memory.has(p),
      statSync: (p) => memory.get(p) && { isFile: () => true, isDirectory: () => false, size: memory.get(p).length },
      readFileSync: (p, as) => (as ? memory.get(p).toString(as) : memory.get(p)),
    },
  });
  const { local, flush } = api;
  const changed = () => void flush(false);
  local.onChange(page.hear);
  local.started();
  function write(path, value) {
    if (value === null) {
      for (const p of memory.keys()) if (p === path || p.startsWith(path + '/')) memory.delete(p);
    } else memory.set(path, Buffer.from(value));
    touched.add(path);
    written.forEach((f) => f(path));
  }
  const run = outerRun(
    [
      { name: 'edit', mutates: true },
      { name: 'create', writes: true },
    ],
    (_, fn) => fn(),
    acknowledgement(api.mirror, limit),
    captureEdits(api.mirror.capture),
  );
  async function answer(mutates, fn) {
    try {
      const result = await run(mutates === true ? 'edit' : mutates || 'read', fn);
      trace.push('ok');
      return result;
    } catch (e) {
      if (!(e instanceof Unconfirmed)) throw e;
      trace.push('applied ' + e.result);
      return 'unconfirmed';
    }
  }
  function edit(value, nested = false) {
    return answer(true, () => {
      trace.push('begin');
      write(file, value);
      if (nested) changed();
      write(history, value);
      committed = true;
      trace.push('commit', 'unlock');
      changed();
      return 'ok';
    });
  }
  return {
    ...api,
    run,
    changed,
    edit,
    answer,
    local,
    disk,
    made,
    errors,
    trace,
    write,
    touched,
    pause() {
      const gate = { enter: Promise.withResolvers(), exit: Promise.withResolvers() };
      gates.push(gate);
      return { entered: gate.enter.promise, release: gate.exit.resolve };
    },
    close() {
      assert.ok(committed);
      let warned = false;
      closing({ preventDefault: () => (warned = true) });
      trace.push('close');
      return { warned, reopened: new Map(disk) };
    },
  };
}

test('outer acknowledgement waits for both files across a nested change and an older mirror', async () => {
  const t = await tab(),
    old = t.pause(),
    next = t.pause();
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
});

test('quota refusal parks after three attempts, resume writes latest bytes', async () => {
  const t = await tab();
  t.errors.push(...Array(6).fill('QuotaExceededError'));
  assert.equal(await t.edit('C'), 'unconfirmed');
  await t.flush();
  assert.equal(t.touched.size, 0);
  assert.equal(t.made.size, 0); // no empty file is left (#3096)
  assert.equal(t.local.copy(project).state, 'unsaved');
  assert.ok(t.close().warned);
  t.write(file, 'D');
  t.resumeMirror();
  await t.flush();
  assert.equal(t.disk.get(file), 'D');
  assert.equal(t.local.unsaved(), false);
});

test('worker failures keep the guard and retry without claiming any file', async () => {
  const t = await tab({ worker: true });
  t.errors.push(...Array(6).fill('InvalidStateError'));
  assert.equal(await t.edit('E'), 'unconfirmed');
  await t.flush();
  assert.equal(t.local.copy(project).state, 'unsaved');
  assert.equal(t.close().warned, true);
  assert.equal(t.disk.size, 0);
  assert.equal(
    t.trace.some((x) => /^(tell|remember) /.test(x)),
    false,
  );
  assert.equal(t.trace.filter((x) => x === 'terminate').length, 6);
  t.resumeMirror();
  await t.flush();
  assert.equal(t.close().warned, false);
  assert.equal(t.disk.get(history), 'E');
});

test('overlapping edits cannot acknowledge while the latest bytes are blocked', async () => {
  const t = await tab(),
    a = t.pause(),
    b = t.pause();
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
  const t = await tab(),
    g = t.pause();
  const edit = t.edit('A');
  await g.entered;
  const requests = () => t.trace.filter((x) => x === 'request').length;
  const before = requests();
  for (let i = 0; i < 100; i++) assert.equal(await t.answer(false, () => i), i);
  assert.equal(requests(), before);
  g.release();
  assert.equal(await edit, 'ok');
});

test('transient close failure is retried by the queued pass', async () => {
  const t = await tab();
  t.errors.push('InvalidStateError');
  assert.equal(await t.edit('A'), 'ok');
  assert.equal(t.disk.get(file), 'A');
  assert.equal(t.local.unsaved(), false);
});

test('memory-only mode never confirms', async () => {
  const t = await tab();
  t.local.memory = 'NotAllowedError';
  assert.equal(await t.edit('A'), 'unconfirmed');
  assert.ok(t.close().warned);
});

test('one file can be durable while the history write still waits', async () => {
  const t = await tab(),
    f = t.pause(),
    h = t.pause();
  const reply = t.edit('A');
  await f.entered;
  f.release();
  await h.entered;
  assert.equal(t.local.copy(project).state, 'pending');
  assert.equal(t.disk.get(file), 'A');
  assert.equal(t.disk.has(history), false);
  assert.equal(t.trace.includes('ok'), false);
  h.release();
  assert.equal(await reply, 'ok');
});

test('writes-only outer new_project waits once after its nested mutation', async () => {
  const t = await tab(),
    g = t.pause();
  const reply = t.answer('create', async () => {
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

test('timeout returns the applied commit once and does not unlock an unfinished close', async (t) => {
  const a = await tab({ limit: 100 });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = a.pause();
  let calls = 0;
  const result = { commit: 'first' };
  const reply = a.run('edit', () => {
    calls++;
    a.write(file, 'A');
    return result;
  });
  await gate.entered;
  t.mock.timers.tick(100);
  await assert.rejects(reply, (e) => e instanceof Unconfirmed && e.result === result);
  assert.equal(calls, 1);
  assert.equal(a.local.unsaved(), true);
  assert.equal(a.trace.includes('release'), false);
  gate.release();
  await a.flush();
  assert.equal(a.disk.get(file), 'A');
  assert.equal(a.local.unsaved(), false);
});

test('a synchronous re-entry queues behind the lock and the next pass remains usable', async () => {
  const a = await tab();
  const lock = navigator.locks.request;
  let inner;
  navigator.locks.request = (...args) => {
    navigator.locks.request = lock;
    inner = a.edit('B');
    return lock(...args);
  };
  await a.edit('A');
  await inner;
  assert.equal(a.disk.get(file), 'B');
  assert.equal(a.disk.get(history), 'B');
  assert.equal(a.trace.filter((x) => x === 'release').length, a.trace.filter((x) => x === 'request').length);
  assert.equal(await a.edit('C'), 'ok');
});

test('a failed worker request cannot release a sibling still installing a file', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const workers = [];
  const write = workerWrite(() => {
    const w = {
      terminate() {
        this.dead = true;
      },
      postMessage() {},
    };
    workers.push(w);
    return w;
  });
  let settled = false;
  const slow = write('a').finally(() => (settled = true));
  const failed = write('b');
  workers[0].onmessage({ data: { id: 2, error: 'refused' } });
  await assert.rejects(failed, /refused/);
  t.mock.timers.tick(60000);
  await Promise.resolve();
  assert.equal(settled, false);
  assert.ok(!workers[0].dead);
  workers[0].onmessage({ data: { id: 1 } });
  await slow;
  const crash = write('c');
  workers[0].onerror({ message: 'crash' });
  await assert.rejects(crash, /crash/);
  assert.ok(workers[0].dead);
  const next = write('d');
  workers[0].onerror({ message: 'late' });
  workers[1].onmessage({ data: { id: 4 } });
  await next;
  workers[1].postMessage = () => {
    throw new Error('clone');
  };
  await assert.rejects(write('e'), /clone/);
  assert.ok(workers[1].dead);
  await assert.rejects(
    workerWrite(() => {
      throw new Error('start');
    })('f'),
    /start/,
  );
});

test('a rejected lock leaves the change guarded and a later request can recover', async () => {
  const a = await tab();
  const lock = navigator.locks.request;
  navigator.locks.request = () => Promise.reject(new Error('no lock'));
  assert.equal(await a.edit('A'), 'unconfirmed');
  assert.ok(a.close().warned);
  navigator.locks.request = lock;
  await a.flush();
  assert.equal(a.close().reopened.get(file), 'A');
});

for (const seed of [7814, 9917])
  test('seeded mirror operations ' + seed, async () => {
    const a = await tab({ worker: seed === 9917 });
    let state = seed,
      latest;
    const actions = ['edit', 'nested', 'overlap', 'quota', 'read', 'delete', 'resume', 'mirror'];
    const seen = new Set();
    for (let i = 0; i < 100; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      const action = actions[state >>> 29];
      seen.add(action);
      let answer;
      if (action === 'read') {
        const before = a.trace.length;
        await a.answer(false, () => i);
        assert.equal(a.trace.slice(before).includes('request'), false);
      } else if (action === 'resume') {
        a.errors.length = 0;
        a.resumeMirror();
        await a.flush();
      } else if (action === 'mirror') await a.flush();
      else if (action === 'delete') {
        latest = undefined;
        answer = await a.answer(true, () => {
          a.write(file, null);
          a.write(history, null);
          return 'ok';
        });
      } else {
        if (action === 'quota') a.errors.push(...Array(6).fill('QuotaExceededError'));
        latest = String(i);
        if (action === 'overlap') [, answer] = await Promise.all([a.edit('older'), a.edit(latest)]);
        else answer = await a.edit(latest, action === 'nested');
      }
      if (answer === 'ok' || !a.local.unsaved()) {
        for (const p of [file, history]) assert.equal(a.disk.get(p), latest, seed + '/' + i + '/' + action);
      }
    }
    assert.equal(seen.size, actions.length);
    a.errors.length = 0;
    a.resumeMirror();
    await a.flush();
    assert.equal(a.local.unsaved(), false);
    for (const p of [file, history]) assert.equal(a.disk.get(p), latest);
  });

test('the fallback closes a short write without installing or acknowledging it', async () => {
  const replies = [];
  const calls = [];
  globalThis.self = { postMessage: (reply) => replies.push(reply) };
  const fileHandle = {
    move: () => calls.push('move'),
    createSyncAccessHandle: () => ({
      truncate() {},
      write() {
        return 1;
      },
      flush() {
        calls.push('flush');
      },
      close() {
        calls.push('close');
      },
    }),
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { getDirectory: () => ({ getFileHandle: () => fileHandle }) } } });
  await import('../../web/src/opfs-writer.ts');
  await self.onmessage({ data: { id: 42, path: 'one', data: new Uint8Array(2) } });
  assert.deepEqual(calls, ['close']);
  assert.match(replies[0].error, /Incomplete OPFS write/);
  delete globalThis.self;
});

test('nested calls finish inside the project lock and only the outer reply waits', async () => {
  const calls = [];
  let locked = false;
  async function kernel(name) {
    calls.push(name);
    if (name === 'inner') {
      assert.equal(locked, true);
      return 'commit';
    }
    locked = true;
    try {
      return await kernel('inner');
    } finally {
      locked = false;
    }
  }
  const outer = outerRun(
    [
      { name: 'outer', writes: true },
      { name: 'inner', mutates: true },
    ],
    kernel,
    async (result) => {
      assert.equal(locked, false);
      calls.push('confirm');
      return result;
    },
    captureEdits(() => () => {}),
  );
  assert.equal(await outer('outer'), 'commit');
  assert.deepEqual(calls, ['outer', 'inner', 'confirm']);
});

const other = '/moga/home/.moga/projects/other/moga.json';
const turn = () => new Promise((resolve) => setImmediate(resolve));
const change = (a, path, value) =>
  a.answer('create', () => {
    a.write(path, value);
    return 'saved';
  });

for (const worker of [false, true])
  test('blocked close isolates projects and retains the lock across fresh deadlines, worker=' + worker, async (t) => {
    const a = await tab({ worker });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const gate = a.pause();
    const first = change(a, file, 'A');
    await gate.entered;
    const b = change(a, other, 'B');
    await turn();
    assert.equal(a.disk.get(other), 'B');
    assert.equal(await b, 'saved');
    assert.equal(a.local.unsaved(), true);
    t.mock.timers.tick(15000);
    assert.equal(await first, 'unconfirmed');
    let settled = false;
    const later = change(a, file, 'new').finally(() => (settled = true));
    await turn();
    t.mock.timers.tick(14999);
    await turn();
    assert.equal(settled, false);
    assert.equal(a.trace.includes('release'), false);
    assert.equal(a.disk.has(file), false);
    gate.release();
    assert.equal(await later, 'saved');
    await turn();
    assert.equal(a.disk.get(file), 'new');
    assert.equal(a.local.unsaved(), false);
    assert.equal(a.trace.filter((x) => x === 'release').length, 1);
    assert.equal(a.trace.filter((x) => x === 'request').length, 1);
  });

test('a parked refusal guards the tab but only withholds receipts that include that file', async () => {
  const a = await tab();
  a.errors.push(...Array(3).fill('QuotaExceededError'));
  assert.equal(await change(a, file, 'A'), 'unconfirmed');
  await a.flush();
  assert.equal(a.touched.size, 0);
  for (const path of [other, history]) {
    assert.equal(await change(a, path, 'B'), 'saved');
    assert.equal(a.disk.get(path), 'B');
  }
  assert.equal(a.local.unsaved(), true);
  assert.deepEqual(a.local.copy('/moga/home/.moga/projects/other'), { state: 'unsaved', files: [], elsewhere: 1 });
  a.resumeMirror();
  await a.flush();
  assert.equal(a.local.unsaved(), false);
});

test('one edit across projects waits for both and never replays after timeout', async (t) => {
  const a = await tab();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = a.pause();
  let calls = 0;
  const reply = a.answer('create', async () => {
    calls++;
    a.write(file, 'A');
    await Promise.resolve();
    a.write(other, 'B');
    return 'both';
  });
  await gate.entered;
  await turn();
  assert.equal(a.disk.get(other), 'B');
  t.mock.timers.tick(15000);
  assert.equal(await reply, 'unconfirmed');
  const remove = change(a, project, null);
  await turn();
  assert.equal(a.trace.includes('release'), false);
  gate.release();
  assert.equal(await remove, 'saved');
  await turn();
  assert.equal(a.disk.has(file), false);
  assert.equal(a.disk.get(other), 'B');
  assert.equal(calls, 1);
  assert.equal(a.local.unsaved(), false);
});

for (const seed of [2296, 7529])
  test('seeded project interleavings ' + seed, async (t) => {
    const a = await tab();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let state = seed;
    for (let round = 0; round < 12; round++) {
      const gate = a.pause();
      const blocked = change(a, file, 'old');
      await gate.entered;
      const pending = [];
      let latest = 'old';
      for (let i = 0; i < 8; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        const value = round + '/' + i;
        switch (state >>> 30) {
          case 0:
          case 1:
            latest = state >>> 30 ? value : null;
            pending.push(change(a, file, latest));
            break;
          case 2:
            a.changed();
            break;
          case 3:
            assert.equal(await change(a, other, value), 'saved');
            assert.equal(a.disk.get(other), value);
        }
      }
      await turn();
      t.mock.timers.tick(15000);
      assert.equal(await blocked, 'unconfirmed');
      assert.ok((await Promise.all(pending)).every((x) => x === 'unconfirmed'));
      gate.release();
      await a.flush();
      await turn();
      assert.equal(a.disk.get(file), latest ?? undefined);
      assert.equal(a.local.unsaved(), false);
      assert.equal(a.trace.filter((x) => x === 'release').length, a.trace.filter((x) => x === 'request').length);
    }
  });

test('an expired receipt behind another tab detaches and the next edit gets a full wait', async (t) => {
  const a = await tab();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = Promise.withResolvers();
  const peer = navigator.locks.request('moga-opfs', () => held.promise);
  const first = change(a, file, 'old');
  await turn();
  t.mock.timers.tick(15000);
  assert.equal(await first, 'unconfirmed');
  const second = change(a, file, 'new');
  await turn();
  t.mock.timers.tick(14999);
  assert.equal(a.disk.size, 0);
  held.resolve();
  await peer;
  assert.equal(await second, 'saved');
  await turn();
  assert.equal(a.disk.get(file), 'new');
  assert.equal(a.trace.filter((x) => x.startsWith('writing ')).length, 1);
  assert.equal(a.trace.filter((x) => x === 'release').length, 2);
});

test('a second tab cannot enter between a blocked close and its replacement', async () => {
  const a = await tab();
  const gate = a.pause();
  const first = change(a, file, 'old');
  await gate.entered;
  let observed;
  const peer = navigator.locks.request('moga-opfs', async () => {
    observed = a.disk.get(file);
  });
  const latest = change(a, file, 'new');
  await turn();
  assert.equal(await change(a, other, 'independent'), 'saved');
  assert.equal(observed, undefined);
  gate.release();
  await Promise.all([first, latest, peer]);
  assert.equal(observed, 'new');
  assert.equal(a.trace.filter((x) => x === 'release').length, 2);
});

test('an operation that throws releases capture without resubmitting the edit', async () => {
  const a = await tab();
  let calls = 0;
  await assert.rejects(
    a.run('edit', async () => {
      calls++;
      a.write(file, 'partial');
      throw new Error('failed');
    }),
    /failed/,
  );
  assert.equal(await change(a, other, 'B'), 'saved');
  assert.equal(calls, 1);
  assert.equal(a.disk.get(other), 'B');
  await a.flush();
  assert.equal(a.local.unsaved(), false);
});

test('a timed out lock wait drops its listeners before the lock becomes available', async (t) => {
  const a = await tab();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = Promise.withResolvers();
  const peer = navigator.locks.request('moga-opfs', () => held.promise);
  const add = AbortSignal.prototype.addEventListener,
    remove = AbortSignal.prototype.removeEventListener;
  const listeners = new Set();
  t.mock.method(AbortSignal.prototype, 'addEventListener', function (name, fn, ...args) {
    if (name === 'abort') listeners.add(fn);
    return add.call(this, name, fn, ...args);
  });
  t.mock.method(AbortSignal.prototype, 'removeEventListener', function (name, fn, ...args) {
    if (name === 'abort') listeners.delete(fn);
    return remove.call(this, name, fn, ...args);
  });
  for (let i = 0; i < 5; i++) {
    const pending = change(a, file, String(i));
    await turn();
    assert.equal(listeners.size, 1);
    t.mock.timers.tick(15000);
    assert.equal(await pending, 'unconfirmed');
    assert.equal(listeners.size, 0);
  }
  held.resolve();
  await peer;
  await a.flush();
  await turn();
  assert.equal(a.disk.get(file), '4');
  assert.equal(a.local.unsaved(), false);
  assert.equal(a.trace.filter((x) => x === 'release').length, 2);
});

test('a background close owns only its writes inside an overlapping foreground edit', async () => {
  const a = await tab();
  backgroundSave.capture = a.mirror.capture;
  backgroundSave.confirm = acknowledgement(a.mirror);
  const job = saveBackground();
  const gate = a.pause();
  const foreground = a.answer(true, async () => {
    job.write(() => a.write(file, 'A'));
    const saved = job.finish();
    await gate.entered;
    a.write(other, 'B');
    return { saved };
  });
  const { saved } = await foreground;
  assert.equal(a.disk.get(other), 'B');
  assert.equal(a.disk.has(file), false);
  assert.equal(a.local.unsaved(), true);
  gate.release();
  assert.equal(await saved, true);
  assert.equal(a.disk.get(file), 'A');
  await a.flush();
  assert.equal(a.local.unsaved(), false);
});

test('two background receipts survive a timeout and late close without replay', async (t) => {
  const a = await tab();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  backgroundSave.capture = a.mirror.capture;
  backgroundSave.confirm = acknowledgement(a.mirror);
  const gate = a.pause();
  const first = saveBackground();
  const second = saveBackground();
  first.write(() => a.write(file, 'old'));
  const stalled = first.finish();
  await gate.entered;
  second.write(() => a.write(other, 'B'));
  assert.equal(await second.finish(), true);
  assert.equal(a.disk.get(other), 'B');
  t.mock.timers.tick(15000);
  assert.equal(await stalled, false);
  assert.equal(a.local.unsaved(), true);
  assert.equal(a.trace.includes('release'), false);
  const replacement = saveBackground();
  replacement.write(() => a.write(file, 'new'));
  const later = replacement.finish();
  gate.release();
  assert.equal(await later, true);
  await turn();
  assert.equal(a.disk.get(file), 'new');
  assert.equal(a.local.unsaved(), false);
  assert.equal(a.trace.filter((x) => x === 'release').length, 1);
});
