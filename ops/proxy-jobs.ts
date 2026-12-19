// One admission queue for the heavy work beside drawing in this process: every project's proxies, and transcriptions
// (holdPlace, #2011). A job owns its slot until its last subprocess has closed and temporary files are gone. A fallback
// waiting for software gives its slot back.
import fs from 'node:fs';
import os from 'node:os';
import { Effect, Exit } from 'effect';
import { log, logError } from '../core/log.ts';
import { MIB } from './disk-budget.ts';
import { holdMemory } from './memory-lease.ts';
import type { ProxyControl, ProxyDemand, ProxyWork } from './proxy-work.ts';
import { RenderError, type JobRunner, type Job, type JobProgress, type JobStage, type QueueReason } from './render-jobs.ts';
import { rendering } from './render-outputs.ts';

type Request = {
  work: Pick<ProxyWork, 'dir' | 'src' | 'manual'>;
  /** The class it borrows memory as (docs/decisions/resources.md#classes): `asked` unless it is work for later. */
  cls?: 'asked' | 'later';
  /** GiB it holds of the drawing pool while it runs. */
  gib: number;
  since: number;
  software: boolean;
  ready?: () => void;
  release?: () => void;
  report?: JobProgress;
  stage?: JobStage;
  reason?: QueueReason;
};
type ProxyRequest = Request & { id: string; owner: JobRunner; work: ProxyWork };
/** 4K decode surfaces and filters: about 40 YUV420 frames at 4K. */
const PROXY_GIB = 0.5;
const requests = new Map<string, ProxyRequest>();
/** Work that is no proxy (holdPlace), waiting or running. */
const others = new Set<Request>();
const stopped = new Set<string>();
const windows = new Map<string, { dir: string; demand: ProxyDemand; updated: number }>();
let seq = 0;

/** Only a window's latest demand counts. Don't start or stop work on each playhead update. */
export function proxyDemand(dir: string, demand: ProxyDemand): void {
  windows.set(JSON.stringify([dir, demand.window]), { dir, demand, updated: Date.now() });
  if (requests.size || others.size) wake();
}

function priorities(now: number) {
  // Busy windows report once a second. A closed window can't keep blocking work; a paused one can
  // still tell us what will play next without a heartbeat.
  let busy = rendering();
  let late = false;
  let playing = false;
  const wanted = new Map<string, Map<string, number>>();
  for (const [window, { dir, demand, updated }] of windows) {
    const age = now - updated;
    if (age > 120_000) {
      windows.delete(window);
      continue;
    }
    const fresh = age < 3000;
    playing ||= fresh && demand.playing;
    busy ||= fresh && demand.busy;
    late ||= fresh && demand.late;
    if (fresh && demand.busy) continue;
    const clips = wanted.get(dir) ?? new Map<string, number>();
    wanted.set(dir, clips);
    for (const { src, at, missing } of demand.clips) {
      // No reliable duration estimate before probing: use first need, then order of arrival.
      const rank = at <= 0 && missing ? 0 : at <= 0 && fresh && demand.late ? 1 : 2 + at;
      clips.set(src, Math.min(clips.get(src) ?? Infinity, rank));
    }
  }
  const rank = ({ work, since }: Request) => {
    if (work.manual) return 0;
    const order = wanted.get(work.dir)?.get(work.src) ?? Infinity;
    // After a minute even an import gets a turn alongside the current frame, oldest first.
    return now - since >= 60_000 ? Math.min(2, order) : order;
  };
  return { busy, playing, late, rank };
}

let scheduled = false;
let retry: NodeJS.Timeout | undefined;
function wake() {
  if (scheduled) return;
  scheduled = true;
  setImmediate(admit);
}

function admit() {
  scheduled = false;
  clearTimeout(retry);
  const all = [...requests.values(), ...others];
  const waiting = all.filter((r) => r.ready);
  if (!waiting.length) return;
  const running = all.filter((r) => r.release);
  const { busy, playing, late, rank } = priorities(Date.now());
  const cpus = os.availableParallelism();
  const disk = new Map<string, number>();
  let memoryFull = false;
  const reason = (request: Request): QueueReason | undefined => {
    if (running.length >= 2) return 'capacity';
    if (request.software && running.some((r) => r.software)) return 'software';
    if (busy || (late && (rank(request) > 1 || running.length))) return 'foreground';
    if (playing && running.length) return 'foreground';
    // Leave CPU time for the Studio and the OS alongside two decode/filter threads per job.
    if (cpus < 4 && running.length) return 'cpu';
    const { dir } = request.work;
    const proxy = !others.has(request);
    if (proxy && !disk.has(dir)) {
      try {
        const { bavail, bsize } = fs.statfsSync(dir);
        disk.set(dir, bavail * bsize);
      } catch {
        // An unreadable project will fail the probe with the filesystem's own reason.
      }
    }
    // Keep 256 MiB free per writer even for a short proxy. The footage cache sets the long-term cap.
    if (proxy && (disk.get(dir) ?? Infinity) < (running.length + 1) * 256 * MIB) return 'disk';
    if (!memoryFull) request.release = holdMemory(request.gib, { class: request.cls ?? 'asked' });
    // Asked for by a person and with nothing else to wait on, it goes on as a render's first page does; work for
    // later waits for room.
    if (!request.release && !proxy && !running.length && request.cls !== 'later') request.release = () => {};
    if (!request.release) {
      memoryFull = true;
      return 'memory';
    }
  };
  let blocked = false;
  if (running.length < 2) waiting.sort((a, b) => rank(a) - rank(b) || a.since - b.since);
  for (const request of waiting) {
    const why = reason(request);
    if (why) {
      blocked = true;
      if (request.reason !== why) {
        request.stage = 'queued';
        request.report?.(0, 0, 'queued', why);
      }
      request.reason = why;
      continue;
    }
    running.push(request);
    request.reason = undefined;
    const ready = request.ready!;
    request.ready = undefined;
    ready();
  }
  // Full slots wake the queue when released. Device pressure and a vanished window need a recheck.
  if (blocked && running.length < 2) retry = setTimeout(wake, 1000);
}

function waitForSlot(request: Request, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      request.ready = undefined;
      reject(signal.reason);
    };
    signal.addEventListener('abort', stop, { once: true });
    request.ready = () => {
      signal.removeEventListener('abort', stop);
      resolve();
    };
    wake();
  });
}

async function execute(request: ProxyRequest, signal: AbortSignal) {
  await waitForSlot(request, signal);
  signal.throwIfAborted();
  let last = -Infinity;
  let timer: NodeJS.Timeout | undefined;
  let frames = 0,
    count = 0;
  const progress: ProxyControl['progress'] = (next, done = frames, total = count) => {
    if (request.stage === next && frames === done && count === total) return;
    clearTimeout(timer);
    if (signal.aborted) return;
    frames = done;
    count = total;
    const send = () => {
      if (signal.aborted) return;
      last = performance.now();
      request.stage = next;
      request.report!(frames, count, next);
    };
    const delay = 250 - (performance.now() - last);
    if (request.stage === next && delay > 0) timer = setTimeout(send, delay);
    else send();
  };
  // A probe can outlast a change of focus. Re-enter in the original queue position
  // before taking the writer lock, keeping the probe result and the same job.
  const reenter = async () => {
    clearTimeout(timer);
    request.release?.();
    request.release = undefined;
    await waitForSlot(request, signal);
    signal.throwIfAborted();
  };
  progress('probing');
  try {
    return await request.work.run({
      signal,
      progress,
      beforeEncode: reenter,
      software: async (run) => {
        request.software = true;
        await reenter();
        return run();
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function program(request: ProxyRequest, report: JobProgress) {
  return Effect.scoped(
    Effect.gen(function* () {
      const running = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const controller = new AbortController();
          request.report = report;
          const result = execute(request, controller.signal);
          return { controller, result };
        }),
        ({ controller, result }, exit) =>
          Effect.promise(async () => {
            if (!Exit.isSuccess(exit)) controller.abort();
            await result.catch(() => {});
            request.release?.();
            request.release = undefined;
            wake();
          }),
      );
      return yield* Effect.tryPromise({
        try: () => running.result,
        catch: (error) => {
          const ref = logError('proxy.failed', error, { data: { job: request.id } });
          return new RenderError({ message: `${error instanceof Error ? error.message : error} (${ref})` });
        },
      });
    }),
  );
}

/** A place in the queue for other heavy work beside the proxies. Asked for by a person (`asked`, the default), it waits
 * for what a proxy made by hand waits for (a render, a gesture, a free slot); work for `later` (a waveform worked out on
 * import) waits as a proxy nobody waits on does: behind what playback needs, and for room in the pool. Told why through
 * `queued`. Resolves with the function that gives the place back. */
export async function holdPlace(o: { gib: number; signal: AbortSignal; class?: 'asked' | 'later'; queued?: (why: QueueReason) => void }): Promise<() => void> {
  const request: Request = {
    work: { dir: '', src: '', manual: o.class !== 'later' },
    cls: o.class ?? 'asked',
    gib: o.gib,
    since: Date.now(),
    software: false,
    report: (_done, _total, _stage, why) => why && o.queued?.(why),
  };
  others.add(request);
  const leave = () => {
    if (!others.delete(request)) return;
    request.release?.();
    wake();
  };
  try {
    await waitForSlot(request, o.signal);
    o.signal.throwIfAborted();
  } catch (e) {
    leave();
    throw e;
  }
  return leave;
}

/** Manual creation retries even a previously cancelled or failed version. Ordinary prefetch leaves it alone. */
export function queueProxy(runner: JobRunner, work: ProxyWork): Job | undefined {
  const shared = requests.get(work.key);
  if (shared) {
    if (work.manual && !shared.work.manual) {
      shared.work.manual = true;
      wake();
    }
    return runner.follow(shared.owner, shared.id);
  }
  if (!work.manual && stopped.has(work.key)) return;
  const id = `proxy-${++seq}`;
  const request: ProxyRequest = { id, owner: runner, work, gib: PROXY_GIB, since: Date.now(), software: false };
  requests.set(work.key, request);
  const input = { src: work.src, size: work.size, format: work.format };
  log('info', 'proxy.queued', { data: { job: id, ...input } });
  return runner.start('proxy', input, (report) => program(request, report), {
    id,
    stage: 'queued',
    end: (status, explicitlyCancelled) => {
      requests.delete(work.key);
      if (status === 'failed' || (status === 'cancelled' && explicitlyCancelled)) stopped.add(work.key);
      else stopped.delete(work.key);
      log('info', 'proxy.ended', { data: { job: id, status } });
    },
  });
}
