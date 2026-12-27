import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { test, type TestContext } from 'node:test';
import { setImmediate as tick, setTimeout as sleep } from 'node:timers/promises';
import { setMemoryCap } from '../ops/memory.ts';
import { holdMemory, poolState } from '../ops/memory-lease.ts';
import { Effect } from 'effect';
import { holdPlace, holdRenderPlace, inRenderPlace, queueProxy, proxyDemand } from '../ops/proxy-jobs.ts';
import type { ProxyDemand, ProxyWork } from '../ops/proxy-work.ts';
import { JobRunner, type Job } from '../ops/render-jobs.ts';
import { claimOutputs } from '../ops/render-outputs.ts';
import { Renderer } from '../ops/render.ts';
import { Project } from '../ops/project.ts';
import { reservedMiB } from '../ops/memory-ledger.ts';
import { schedules } from './collaboration-seeds.ts';
import { tmpProject } from './helpers.ts';

/** Other programs hold this machine's memory. */
function shortOfMemory(t: TestContext) {
  return freeMemory(t, 256, 1);
}

/** The device says `mib` free (`percent` of its memory on macOS). */
function freeMemory(t: TestContext, mib: number, percent: number) {
  const read = fs.readFileSync;
  const run = child.execFileSync;
  const mocks = [
    t.mock.method(os, 'freemem', () => mib * 2 ** 20),
    t.mock.method(fs, 'readFileSync', (f: fs.PathOrFileDescriptor, o?: BufferEncoding) =>
      f === '/proc/meminfo' ? `MemAvailable: ${mib * 1024} kB` : read(f, o as BufferEncoding),
    ),
    // macOS says it as a percent of the machine's own memory
    t.mock.method(child, 'execFileSync', (...a: Parameters<typeof run>) =>
      (a[1] as string[] | undefined)?.includes('kern.memorystatus_level') ? `${percent}\n` : run(...a),
    ),
  ];
  syncBuiltinESMExports();
  return () => {
    for (const m of mocks) m.mock.restore();
    syncBuiltinESMExports();
  };
}

class Window extends JobRunner {
  close() {
    return this.stopJobs();
  }
}

const dir = os.tmpdir();
const work = (src: string, run: ProxyWork['run'] = async () => true): ProxyWork => ({
  dir,
  src,
  key: dir + '/' + src,
  size: 720,
  format: 'h264',
  manual: false,
  run,
});
const demand = (change: Partial<ProxyDemand>) => proxyDemand(dir, { window: 'window', busy: false, playing: false, late: false, clips: [], ...change });
async function until(ready: () => boolean) {
  const limit = Date.now() + 5000;
  while (!ready()) {
    assert.ok(Date.now() < limit, 'job never reached the expected state');
    await tick();
  }
}

test('a folder drop shares two slots across projects, reorders at the next opening, and runs each proxy once', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  setMemoryCap(4);
  const a = new Window();
  const b = new Window();
  const started: number[] = [];
  const release: (() => void)[] = [];
  let active = 0,
    peak = 0;
  const jobs = Array.from({ length: 100 }, (_, i) => {
    const runner = i % 2 ? b : a;
    const task = work(i + '.mp4', async () => {
      started.push(i);
      peak = Math.max(peak, ++active);
      if (i < 2) await new Promise<void>((resolve) => release.push(resolve));
      await tick();
      active--;
    });
    if (runner === b) task.dir = process.cwd();
    const job = queueProxy(runner, task)!;
    assert.equal(job.stage, 'queued');
    assert.equal(queueProxy(runner, task)!.id, job.id);
    return runner.wait(job.id);
  });
  await until(() => started.length >= 2);
  assert.deepEqual(started, [0, 1]);
  demand({ clips: [{ src: '90.mp4', at: 0 }] });
  demand({ busy: true, clips: [{ src: '54.mp4', at: 0 }] });
  release[0]();
  await until(() => a.list().some((j) => j.reason === 'foreground'));
  assert.deepEqual(started, [0, 1]);
  demand({
    clips: [
      { src: '16.mp4', at: 4 },
      { src: '42.mp4', at: 1 },
    ],
  });
  await until(() => started.length >= 3);
  assert.equal(started[2], 42);
  release[1]();
  assert.ok((await Promise.all(jobs)).every((job) => job.status === 'done'));
  assert.equal(peak, 2);
  assert.equal(started.length, 100);
  assert.equal(new Set(started).size, 100);
  assert.equal(poolState().held, 0);
  demand({});
});

test('a press during a probe defers encoding across windows without restarting the probe or holding memory', async (t) => {
  const a = new Window();
  let probes = 0;
  const encoded: string[] = [];
  t.after(() => demand({}));
  const first = queueProxy(
    a,
    work('probed', async ({ beforeEncode }) => {
      probes++;
      demand({ busy: true });
      await beforeEncode();
      encoded.push('probed');
    }),
  )!;
  await until(() => a.describe(first.id).reason === 'foreground' || a.describe(first.id).status !== 'running');
  assert.equal(a.describe(first.id).reason, 'foreground');
  assert.equal(poolState().held, 0);
  const second = queueProxy(a, { ...work('manual', async () => encoded.push('manual')), manual: true })!;
  await until(() => a.describe(second.id).reason === 'foreground' || a.describe(second.id).status !== 'running');
  assert.deepEqual(encoded, []);
  assert.equal((await a.cancel(second.id)).status, 'cancelled');
  demand({});
  assert.equal((await a.wait(first.id)).status, 'done');
  assert.deepEqual(encoded, ['probed']);
  assert.equal(probes, 1);
  assert.equal(poolState().held, 0);
});

test('software fallback yields a slot and only one software encoder runs across windows', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  const a = new Window();
  const b = new Window();
  let release!: () => void;
  const slow = new Promise<void>((resolve) => (release = resolve));
  let active = 0,
    peak = 0;
  const run: ProxyWork['run'] = ({ software }) =>
    software(async () => {
      peak = Math.max(peak, ++active);
      await slow;
      active--;
    });
  const first = queueProxy(a, work('one', run))!;
  const second = queueProxy(b, work('two', run))!;
  await until(() => b.describe(second.id).reason === 'software');
  const third = queueProxy(a, work('hardware'))!;
  assert.equal((await a.wait(third.id)).status, 'done');
  release();
  assert.equal((await a.wait(first.id)).status, 'done');
  assert.equal((await b.wait(second.id)).status, 'done');
  assert.equal(peak, 1);
  assert.equal(poolState().held, 0);
});

test('a shared job survives closing a window and cancellation awaits cleanup before its sole terminal event', async () => {
  const a = new Window();
  const b = new Window();
  let cleaned = false;
  const events: Job[] = [];
  b.on('job', (job) => events.push(job));
  const task = work('shared', async ({ signal, progress }) => {
    progress('encoding', 1, 20);
    await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
    await tick();
    cleaned = true;
  });
  const job = queueProxy(a, task)!;
  assert.equal(queueProxy(b, task)!.id, job.id);
  await until(() => b.describe(job.id).stage === 'encoding');
  await a.close();
  assert.equal(b.describe(job.id).status, 'running');
  assert.equal((await b.cancel(job.id)).status, 'cancelled');
  assert.equal(cleaned, true);
  assert.equal(poolState().held, 0);
  assert.equal((await a.wait(job.id)).status, 'cancelled');
  assert.equal(queueProxy(b, task), undefined);
  assert.equal(events.filter((job) => job.status !== 'running').length, 1);
  assert.ok(events.every((job) => !('fiber' in job)));
  const retry = queueProxy(b, { ...work('shared'), manual: true })!;
  assert.notEqual(retry.id, job.id);
  assert.equal((await b.wait(retry.id)).status, 'done');
});

test('memory, disk and render pressure can each admit zero jobs, then give way to current demand', async (t) => {
  setMemoryCap(2);
  const held = holdMemory(0.5)!;
  const a = new Window();
  let starts = 0;
  const task = work('later', async () => starts++);
  const job = queueProxy(a, task)!;
  await until(() => a.describe(job.id).reason === 'memory');
  assert.equal(starts, 0);
  held();
  const disk = t.mock.method(fs, 'statfsSync', () => ({ bavail: 0, bsize: 4096 }));
  demand({});
  await until(() => a.describe(job.id).reason === 'disk');
  assert.equal(starts, 0);
  disk.mock.restore();
  const finish = claimOutputs(['out.mp4'], 'test');
  demand({});
  await until(() => a.describe(job.id).reason === 'foreground');
  assert.equal(starts, 0);
  const cancelled = queueProxy(
    a,
    work('cancelled', async () => starts++),
  )!;
  assert.equal((await a.cancel(cancelled.id)).status, 'cancelled');
  assert.equal(queueProxy(a, work('cancelled')), undefined);
  finish();
  demand({ late: true, clips: [{ src: 'later', at: 0, missing: true }] });
  assert.equal((await a.wait(job.id)).status, 'done');
  assert.equal(starts, 1);
  demand({});
  setMemoryCap(4);
});

test('failure stays visible until manual retry and rapid progress cannot delay stage changes', async () => {
  const a = new Window();
  const task = work('bad', async () => {
    throw new Error('encoder unavailable');
  });
  const failed = await a.wait(queueProxy(a, task)!.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error!, /encoder unavailable/);
  assert.equal(queueProxy(a, task), undefined);
  const stages: Job['stage'][] = [];
  a.on('job', (job) => {
    if (job.status === 'running') stages.push(job.stage);
  });
  const retry = queueProxy(a, {
    ...task,
    manual: true,
    run: async ({ progress }) => {
      for (let i = 1; i <= 100; i++) progress('encoding', i, 100);
      await sleep(300);
      progress('validating', 100, 100);
      return 'ready';
    },
  })!;
  const done = await a.wait(retry.id);
  assert.equal(done.result, 'ready');
  assert.equal(done.done, 100);
  assert.deepEqual(stages, ['queued', 'probing', 'encoding', 'encoding', 'validating']);
  assert.equal(poolState().held, 0);
});

test('closing the renderer stops running and queued work without suppressing a later automatic request', async () => {
  const project = new Project(tmpProject());
  const renderer = new Renderer(project);
  let cleaned = false;
  let started = false;
  demand({ playing: true });
  const running = queueProxy(
    renderer,
    work('running', async ({ signal }) => {
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      await tick();
      cleaned = true;
    }),
  )!;
  const waiting = queueProxy(
    renderer,
    work('waiting', async () => (started = true)),
  )!;
  await until(() => renderer.describe(waiting.id).reason === 'foreground');
  await renderer.close();
  assert.equal(cleaned, true);
  assert.equal(started, false);
  assert.equal(renderer.describe(running.id).status, 'cancelled');
  assert.equal(renderer.describe(waiting.id).status, 'cancelled');
  assert.equal(poolState().held, 0);
  demand({});
  const reopened = new Renderer(project);
  const next = queueProxy(reopened, work('running'))!;
  assert.equal((await reopened.wait(next.id)).status, 'done');
  await reopened.close();
});

test('manual creation promotes an automatic request even during probing', async () => {
  const a = new Window();
  demand({ busy: true });
  let release!: () => void;
  const task: ProxyWork = work('promoted', async () => {
    await new Promise<void>((resolve) => (release = resolve));
    return task.manual;
  });
  const job = queueProxy(a, task)!;
  await until(() => a.describe(job.id).reason === 'foreground');
  demand({});
  await until(() => a.describe(job.id).stage === 'probing');
  const same = queueProxy(a, { ...work('promoted'), manual: true })!;
  assert.equal(same.id, job.id);
  release();
  assert.equal((await a.wait(job.id)).result, true);
});

schedules('with the device short of memory for good, proxies go on one at a time and none is left waiting', async (seed, r, t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  setMemoryCap(4);
  t.after(() => setMemoryCap(0));
  t.after(shortOfMemory(t));
  // the reading of free memory is kept for a second
  await sleep(1100);
  const windows = [new Window(), new Window()];
  let active = 0,
    peak = 0,
    ran = 0;
  const waits: Promise<Job>[] = [];
  for (let i = 0; i < 24; i++) {
    const runner = windows[Math.floor(r() * 2)]!;
    const software = r() < 0.3;
    const encode = async () => {
      peak = Math.max(peak, ++active);
      await sleep(r() * 8);
      active--;
    };
    const task = work(`short-${seed}-${i}.mp4`, async ({ beforeEncode, software: again }) => {
      await beforeEncode();
      await encode();
      if (software) await again(encode);
      ran++;
    });
    task.manual = r() < 0.3;
    const job = queueProxy(runner, task)!;
    waits.push(runner.wait(job.id));
    if (r() < 0.2) void runner.cancel(job.id);
    if (r() < 0.4) await sleep(r() * 10);
  }
  const ended = await Promise.all(waits);
  assert.ok(ended.every((j) => j.status === 'done' || j.status === 'cancelled'));
  assert.ok(ran >= ended.filter((j) => j.status === 'done').length && ran > 0);
  assert.equal(peak, 1);
  assert.equal(poolState().held, 0);
  assert.equal(reservedMiB(), 0);
});

schedules('exports and a job a person asked for take the two places in turn: no export asked after it goes first (#3028)', async (seed, r, t) => {
  // formal/job-places/Places.tla is the model; here the queue itself, with exports asked and ended in a random order,
  // on a device with the cores and memory for a job beside an export
  t.mock.method(os, 'availableParallelism', () => 8);
  setMemoryCap(4);
  t.after(() => setMemoryCap(0));
  t.after(freeMemory(t, 16 * 1024, 80));
  // the reading of free memory is kept for a second
  await sleep(1100);
  type Held = { order: number; given?: () => void; settled: boolean; stop?: AbortController };
  const stop = new AbortController();
  const exports: Held[] = [];
  let order = 0;
  const asked: Held = { order: Infinity, settled: false };
  let askedAt = -1;
  const take = (h: Held, place: Promise<() => void>) =>
    void place.then(
      (give) => {
        h.given = give;
        h.settled = true;
      },
      () => {}, // stopped at the end, still waiting
    );
  const running = () => exports.filter((h) => h.given).length + (asked.given ? 1 : 0);
  try {
    for (let step = 0; step < 40; step++) {
      const roll = r();
      if (askedAt < 0 && (step === 20 || roll < 0.08)) {
        askedAt = asked.order = order++;
        take(asked, holdPlace({ gib: 0.5, signal: stop.signal }));
      } else if (roll < 0.55) {
        const h: Held = { order: order++, settled: false, stop: new AbortController() };
        exports.push(h);
        take(h, holdRenderPlace({ signal: AbortSignal.any([stop.signal, h.stop!.signal]) }));
      } else if (roll < 0.65) {
        // a person cancels an export that still waits: it leaves the queue and holds nothing
        const waits = exports.filter((h) => !h.settled);
        const gone = waits[Math.floor(r() * waits.length)];
        if (gone) {
          gone.stop!.abort();
          exports.splice(exports.indexOf(gone), 1);
        }
      } else {
        const on = exports.filter((h) => h.given);
        const end = on[Math.floor(r() * on.length)];
        if (end) {
          end.given!();
          end.given = undefined;
          exports.splice(exports.indexOf(end), 1);
        }
      }
      for (let i = 0; i < 5; i++) await tick();
      assert.ok(running() <= 2, `never more than two places (step ${step})`);
      if (askedAt >= 0 && !asked.settled)
        assert.ok(!exports.some((h) => h.settled && h.order > askedAt), `an export asked after the job went first (step ${step})`);
      // a free place never stays empty while something waits for it
      const waiting = exports.some((h) => !h.settled) || (askedAt >= 0 && !asked.settled);
      assert.ok(!waiting || running() === 2, `something waits beside a free place (step ${step})`);
    }
    // the exports end: the asked job, if still waiting, gets its place
    if (askedAt < 0) {
      askedAt = asked.order = order++;
      take(asked, holdPlace({ gib: 0.5, signal: stop.signal }));
    }
    while (!asked.settled) {
      const on = exports.find((h) => h.given);
      assert.ok(on, 'the job waits with no export running');
      on.given!();
      on.given = undefined;
      exports.splice(exports.indexOf(on), 1);
      for (let i = 0; i < 5; i++) await tick();
    }
  } finally {
    stop.abort();
    asked.given?.();
    for (const h of exports) h.given?.();
    await tick();
  }
  assert.equal(poolState().held, 0);
});

test('an export starts at once beside two proxies nobody waits on, and one that waited says it is under way again (#3028)', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  setMemoryCap(4);
  t.after(() => setMemoryCap(0));
  t.after(freeMemory(t, 16 * 1024, 80));
  await sleep(1100);
  demand({});
  const a = new Window();
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  let started = 0;
  const slow = (src: string) =>
    work(src, async ({ beforeEncode }) => {
      started++;
      await beforeEncode();
      await gate;
      return true;
    });
  const proxies = [queueProxy(a, slow('auto-1.mp4'))!, queueProxy(a, slow('auto-2.mp4'))!];
  const stop = new AbortController();
  t.after(() => (open(), stop.abort()));
  await until(() => started === 2);
  let leave: (() => void) | undefined;
  void holdRenderPlace({ signal: stop.signal }).then((l) => (leave = l));
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(leave, 'the export did not wait for proxies nobody waits on');
  // two exports fill the places a person's work takes: a third waits, then says it is encoding once it has one
  let second!: () => void;
  second = await holdRenderPlace({ signal: stop.signal });
  const job = a.start('render', {}, (progress) => inRenderPlace(Effect.succeed(1), progress));
  await until(() => a.describe(job.id).stage === 'queued');
  leave();
  assert.equal((await a.wait(job.id)).stage, 'encoding');
  second();
  open();
  for (const p of proxies) await a.wait(p.id);
  stop.abort();
  demand({});
});

test('an export cancelled while it waits for a place ends at once, and the places add up after (#3028)', async (t) => {
  t.mock.method(os, 'availableParallelism', () => 8);
  const a = new Window();
  const stop = new AbortController();
  t.after(() => stop.abort());
  const first = await holdRenderPlace({ signal: stop.signal });
  const second = await holdRenderPlace({ signal: stop.signal });
  let ran = false;
  const job = a.start('render', {}, (progress) =>
    inRenderPlace(
      Effect.sync(() => (ran = true)),
      progress,
    ),
  );
  await until(() => a.describe(job.id).stage === 'queued');
  const asked = Date.now();
  assert.equal((await a.cancel(job.id)).status, 'cancelled');
  assert.ok(Date.now() - asked < 1000, 'the cancel waited for a place to free');
  first();
  // one place is held and one is free: the next export gets it at once, and a third waits
  let next: (() => void) | undefined;
  void holdRenderPlace({ signal: stop.signal }).then((l) => (next = l));
  let third: (() => void) | undefined;
  void holdRenderPlace({ signal: stop.signal }).then(
    (l) => (third = l),
    () => {},
  );
  for (let i = 0; i < 5; i++) await tick();
  assert.ok(next, 'the place the cancelled export would have had was free');
  assert.equal(third, undefined, 'the cancelled export gave back a place it never had');
  assert.equal(ran, false);
  second();
  next!();
  await until(() => third !== undefined);
  third!();
});
