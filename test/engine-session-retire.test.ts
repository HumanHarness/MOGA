// Exercise the real engine. Only the order in which Node reports a dead pipe or a late close is controlled.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Effect, Fiber } from 'effect';
import { PNG } from 'pngjs';
import { engineBinary } from '../ops/engine-render.ts';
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
  const children: ChildProcess[] = [];
  const starts = channel('child_process');
  const observe = (msg: unknown) => {
    if (!msg || typeof msg !== 'object' || !('process' in msg) || !(msg.process instanceof ChildProcess)) return;
    const child = msg.process;
    child.once('spawn', () => {
      if (child.spawnargs.includes('--serve') && child.spawnargs.includes(dir)) children.push(child);
    });
  };
  starts.subscribe(observe);
  const release = async () => {
    letGoOfEngine(dir);
    await t.waitFor(
      () => {
        assert.equal(keptEngines(), before);
        for (const c of children) {
          assert.ok(c.pid);
          assert.throws(() => process.kill(c.pid!, 0), { code: 'ESRCH' });
        }
      },
      { timeout: 10000 },
    );
  };
  t.after(async () => {
    starts.unsubscribe(observe);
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
  const held = Promise.withResolvers<void>();
  let deliver = () => {};
  t.mock.method(child, 'emit', (name: string, ...args: unknown[]) => {
    if (name !== 'close') return emit(name, ...args);
    deliver = () => emit(name, ...args);
    held.resolve();
    return true;
  });
  assert.ok(child.kill('SIGKILL'));
  await held.promise;
  const timer = setTimeout(() => deliver(), 650);
  try {
    await Promise.all([still(160), still(180)]);
    assert.equal(children.length, 2);
  } finally {
    clearTimeout(timer);
    deliver();
  }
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
