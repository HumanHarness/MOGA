// Exercise the real engine. Only the order in which Node reports a dead pipe or a late close is controlled.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { sessionChildren } from './session-children.ts';
import { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Effect, Fiber } from 'effect';
import { PNG } from 'pngjs';
import { memoryCap, setMemoryCap } from '../ops/memory.ts';
import { others } from '../ops/memory-ledger.ts';
import { home } from '../ops/projects.ts';
import { engineBinary, engineMemoryArgs } from '../ops/engine-render.ts';
import { sessionStills, keptEngines, letGoOfEngine } from '../ops/engine-session.ts';
import { tmpProject } from './helpers.ts';

const skip = !fs.existsSync(engineBinary()) && 'moga-gpu is not built';
const film = `export default (<Composition id="cut" width={320} height={180} fps={30} duration={3}>
  <Rect id="red" w={100} h={80} fill="#ff0000" />
</Composition>);`;
function project(t: TestContext, source = film) {
  const dir = tmpProject();
  const rel = 'compositions/cut.tsx';
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), source);
  const before = keptEngines();
  const children = sessionChildren(t, dir);
  const release = async () => {
    letGoOfEngine(dir);
    await t.waitFor(
      () => {
        assert.equal(keptEngines(), before);
        const peers = others();
        for (const c of children) {
          assert.ok(c.pid);
          assert.throws(() => process.kill(c.pid!, 0), { code: 'ESRCH' });
          assert.ok(!peers.some((peer) => peer.pid === c.pid));
          const dir = path.join(home(), 'memory');
          if (fs.existsSync(dir)) assert.ok(!fs.readdirSync(dir).some((file) => file.startsWith(c.pid + '.')));
        }
      },
      { timeout: 10000 },
    );
  };
  t.after(async () => {
    await release();
  });
  const draw = (width: number, frames = [0]) => sessionStills(dir, rel, frames, { outDir: path.join(dir, 'out', String(width)), width });
  const still = async (width: number) => {
    const answer = await Effect.runPromise(draw(width));
    assert.ok(answer?.[0]);
    assert.equal(PNG.sync.read(fs.readFileSync(answer[0].file)).width, width);
  };
  return { dir, rel, children, release, draw, still };
}

test('exit retires a process before close even with a queued still', { skip, timeout: 30000 }, async (t) => {
  const { children, still } = project(t);
  await still(120);
  const child = children[0]!;
  // Hold only the close notification. The OS process is already gone.
  const emit = child.emit.bind(child);
  let held = false;
  let deliver = () => {};
  t.mock.method(child, 'emit', (name: string, ...args: unknown[]) => {
    if (name !== 'close') return emit(name, ...args);
    deliver = () => emit(name, ...args);
    held = true;
    return true;
  });
  assert.ok(child.kill('SIGKILL'));
  await t.waitFor(() => assert.ok(held));
  const timer = setTimeout(() => {
    deliver();
    deliver = () => {};
  }, 650);
  try {
    await Promise.all([still(160), still(180)]);
    assert.equal(children.length, 2);
  } finally {
    clearTimeout(timer);
    deliver();
  }
});

test('an engine whose GPU was lost is not asked again: the next still draws with a new one', { skip, timeout: 30000 }, async (t) => {
  const { children, still, draw } = project(t);
  await still(120);
  const old = children[0]!;
  const stream = old.stdout!;
  const emit = stream.emit.bind(stream);
  const json = Buffer.from(JSON.stringify({ error: 'the GPU stopped drawing', lost: true }));
  const answer = Buffer.alloc(json.length + 8);
  answer.writeUInt32LE(json.length);
  json.copy(answer, 4);
  let said = false;
  // it says so and is still alive: what it answers is what lets go of it, not its exit
  t.mock.method(stream, 'emit', (name: string, ...args: unknown[]) => {
    if (name !== 'data') return emit(name, ...args);
    if (said) return true;
    said = true;
    return emit('data', answer);
  });
  await assert.rejects(Effect.runPromise(draw(160)), /the GPU stopped drawing/);
  assert.equal(old.exitCode, null);
  await still(180);
  assert.equal(children.length, 2);
  old.kill('SIGKILL');
});

function breakPipe(t: TestContext, child: ChildProcess) {
  const input = child.stdin!;
  t.mock.method(
    input,
    'write',
    () => {
      assert.ok(child.kill('SIGKILL'));
      queueMicrotask(() => input.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
      return false;
    },
    { times: 1 },
  );
}

test('EPIPE before exit on a reused engine restarts once and directs queued work to the replacement', { skip, timeout: 30000 }, async (t) => {
  const { children, still } = project(t);
  await still(120);
  breakPipe(t, children[0]!);
  await Promise.all([still(160), still(180)]);
  assert.equal(children.length, 2);
});

test('a late close after a pool switch leaves the replacement and its pipe retry on the new budget', { skip, timeout: 45000 }, async (t) => {
  const initial = memoryCap();
  t.after(() => {
    setMemoryCap(initial);
  });
  const { children, still } = project(t);
  setMemoryCap(4);
  await still(120);
  const old = children[0]!;
  assert.deepEqual(old.spawnargs.slice(-3), engineMemoryArgs(4));
  const emit = old.emit.bind(old);
  let close: (() => void) | undefined;
  t.mock.method(old, 'emit', (name: string, ...args: unknown[]) => {
    if (name !== 'close') return emit(name, ...args);
    close = () => emit(name, ...args);
    return true;
  });
  setMemoryCap(3);
  await still(140);
  await t.waitFor(() => assert.ok(close));
  assert.equal(children.length, 2);
  const next = children[1]!;
  assert.deepEqual(next.spawnargs.slice(-3), engineMemoryArgs(3));
  close!();
  await still(160);
  assert.equal(children.length, 2);
  breakPipe(t, next);
  await still(180);
  assert.equal(children.length, 3);
  assert.deepEqual(children[2]!.spawnargs.slice(-3), engineMemoryArgs(3));
  t.diagnostic(JSON.stringify(children.map((c) => [c.pid, ...c.spawnargs.slice(-3)])));
});

test('interrupting a still before a delayed pipe failure does not replay it', { skip, timeout: 30000 }, async (t) => {
  const { children, still, draw, dir } = project(t);
  await still(120);
  const child = children[0]!;
  const input = child.stdin!;
  let pending = false;
  t.mock.method(input, 'write', () => {
    pending = true;
    return false;
  });
  const work = Effect.runFork(draw(160));
  await t.waitFor(() => assert.ok(pending));
  await Effect.runPromise(Fiber.interrupt(work));
  input.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
  assert.ok(child.kill('SIGKILL'));
  await t.waitFor(() => assert.ok(child.signalCode));
  assert.equal(children.length, 1);
  assert.ok(!fs.existsSync(path.join(dir, 'out', '160', 'f00000.png')));
  await still(180);
  assert.equal(children.length, 2);
});

test('stdout still owns the final pixels between exit and close', { skip, timeout: 30000 }, async (t) => {
  const { children, still } = project(t);
  await still(120);
  const child = children[0]!;
  const stream = child.stdout!;
  const emit = stream.emit.bind(stream);
  const buffered: Buffer[] = [];
  let exited = false;
  t.mock.method(stream, 'emit', (name: string, ...args: unknown[]) => {
    if (name !== 'data') return emit(name, ...args);
    if (!buffered.length) child.stdin!.end();
    assert.ok(Buffer.isBuffer(args[0]));
    buffered.push(args[0]);
    return true;
  });
  child.once('exit', () => {
    exited = true;
  });
  child.prependOnceListener('close', () => {
    assert.ok(exited);
    for (const b of buffered) emit('data', b);
  });
  await still(160);
  assert.ok(buffered.length);
  assert.equal(children.length, 1);
  await still(200);
  assert.equal(children.length, 2);
});

test('a broken pipe after writing a frame does not restart the sequence', { skip, timeout: 30000 }, async (t) => {
  const { children, still, draw, dir } = project(t);
  await still(120);
  const child = children[0]!;
  const input = child.stdin!;
  const write = input.write.bind(input);
  const first = path.join(dir, 'out', '160', 'f00000.png');
  t.mock.method(input, 'write', (b: Buffer) => {
    if (!fs.existsSync(first)) return write(b);
    child.kill('SIGKILL');
    queueMicrotask(() => input.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
    return false;
  });
  await assert.rejects(Effect.runPromise(draw(160, [0, 1])), /EPIPE/);
  assert.equal(children.length, 1);
  assert.equal(PNG.sync.read(fs.readFileSync(first)).width, 160);
  assert.equal(fs.existsSync(path.join(dir, 'out', '160', 'f00001.png')), false);
  await still(180);
});

test('an outside page is never called twice to recover a pipe', { skip, timeout: 30000 }, async (t) => {
  const { dir, rel, children } = project(t, film.replace('</Composition>', '<Html id="page" src="page/index.html" w={120} h={60} /></Composition>'));
  fs.mkdirSync(path.join(dir, 'page'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'page/index.html'), '<p>local</p>');
  let calls = 0;
  const draw = sessionStills(dir, rel, [0], { outDir: path.join(dir, 'out') }, (page) =>
    Effect.sync(() => {
      calls++;
      breakPipe(t, children[0]!);
      return Buffer.alloc(page.width * page.height * 4);
    }),
  );
  await assert.rejects(Effect.runPromise(draw), /EPIPE/);
  assert.equal(calls, 1);
  assert.equal(children.length, 1);
});

test('interrupted, queued and reopened stills keep their own answers', { skip, timeout: 45000 }, async (t) => {
  const { children, still, draw, release } = project(t);
  let seed = 2366;
  const operations = [];
  for (let i = 0; i < 6; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const width = 100 + 2 * i;
    const action = ['release', 'cancel', 'queue', 'kill'][seed % 4]!;
    operations.push(action);
    await still(width);
    if (action === 'cancel') {
      const task = Effect.runFork(draw(240, [0, 1, 2, 3, 4, 5]));
      await new Promise((resolve) => setTimeout(resolve, 5));
      await Effect.runPromise(Fiber.interrupt(task));
    } else if (action === 'queue') await Promise.all([still(190), still(210)]);
    else if (action === 'release') await release();
    else {
      const old = children.at(-1)!;
      old.kill('SIGKILL');
      await t.waitFor(() => assert.ok(old.signalCode));
    }
    await still(width + 20);
  }
  t.diagnostic(JSON.stringify({ seed: 2366, operations, pids: children.map((c) => c.pid) }));
});
