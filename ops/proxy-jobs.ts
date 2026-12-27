// One admission queue for the heavy work beside drawing in this process: every project's proxies, transcriptions
// (holdPlace, #2011) and exports (holdRenderPlace, #3028). A job owns its slot until its last subprocess has closed and temporary files are gone. A fallback
// waiting for software gives its slot back.
import fs from 'node:fs';
import os from 'node:os';
import { Effect, Exit } from 'effect';
import { log, logError } from '../core/log.ts';
import { PLACES } from './cores.ts';
import { MIB } from './disk-budget.ts';
import { deviceShort } from './memory.ts';
import { reserveChild, reservePlace } from './memory-ledger.ts';
import { withFfmpegBudget } from './ffmpeg.ts';
import { holdMemory, unanswered, whenAnswered } from './memory-lease.ts';
import type { ProxyControl, ProxyDemand, ProxyWork } from './proxy-work.ts';
import { RenderError, type JobRunner, type Job, type JobProgress, type JobStage, type QueueReason } from './render-jobs.ts';
import { rendering } from './render-outputs.ts';

type Request = {
  work: Pick<ProxyWork, 'dir' | 'src' | 'manual'>;
  /** GiB it holds of the drawing pool while it runs. */
  gib: number;
  since: number;
  software: boolean;
  ready?: () => void;
  release?: () => void;
  report?: JobProgress;
  stage?: JobStage;
  reason?: QueueReason;
  /** `later`: work nobody waits on (the timeline's stills, ops/clip-stills.ts), which starts only with nothing else
   * running or waiting ahead of it and not while a window plays late, and gives its memory back when asked. `extra`: a
   * further place for work that already has one, which gives it back when anything else wants it. (Default `asked`,
   * docs/decisions/resources.md#classes.) */
  cls?: 'asked' | 'later' | 'extra';
  giveBack?: () => void;
  /** An export: of the class a person asked for, it takes a place in turn, but holds no memory here (the engine
   * accounts for its own) and does not wait for the Studio's drawing, as an export never has. */
  render?: boolean;
  /** An extra place has been asked for. */
  askedBack?: boolean;
};
type ProxyRequest = Request & { id: string; owner: JobRunner; work: ProxyWork };
/** 4K decode surfaces and filters: about 40 YUV420 frames at 4K. */
const PROXY_GIB = 0.5;
const requests = new Map<string, ProxyRequest>();
/** A later request's rank: behind every proxy and asked job. */
const LATER_RANK = Number.MAX_SAFE_INTEGER;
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
  let busy = false;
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
  const rank = ({ work, since, cls }: Request) => {
    if (cls === 'extra') return Infinity;
    // after every proxy and every job a person asked for, whatever their age
    if (cls === 'later') return LATER_RANK;
    if (work.manual) return 0;
    const order = wanted.get(work.dir)?.get(work.src) ?? Infinity;
    // After a minute even an import gets a turn alongside the current frame, oldest first.
    return now - since >= 60_000 ? Math.min(2, order) : order;
  };
  return { busy, playing, late, rank };
}

// what was asked of the broker for a job here may have come
whenAnswered(() => requests.size + others.size && wake());

function askBack(r: Request) {
  if (r.askedBack || !r.release) return;
  r.askedBack = true;
  r.giveBack?.();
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
  const running = all.filter((r) => r.release);
  const extras = running.filter((r) => r.cls === 'extra');
  if (!waiting.length && !extras.length) return;
  const { busy, playing, late, rank } = priorities(Date.now());
  // An export holds a place like any job a person asked for (#3028); one that holds none yet (claimed, about to ask)
  // still keeps work nobody asked for off the cores.
  const exporting = rendering() || running.some((r) => r.render);
  // An extra place only uses what nobody else wants: the Studio's drawing and any job waiting for a place come first.
  if (busy || exporting || playing || late || waiting.some((r) => (r.cls ?? 'asked') === 'asked')) extras.forEach(askBack);
  const cpus = os.availableParallelism();
  const disk = new Map<string, number>();
  let memoryFull = false;
  // nobody has said yet that there is none: nothing to tell
  let asking = false;
  const full = () => {
    asking = unanswered();
    memoryFull = true;
  };
  const reason = (request: Request): QueueReason | undefined => {
    if (request.cls === 'later') {
      // never beside other heavy work, and while a window plays only when playback has room: on time, on a computer
      // with cores to spare; a stretch of later work is short (a few stills), so what comes after waits little
      if (running.length || busy || exporting) return 'capacity';
      if (playing && (late || cpus < 4)) return 'foreground';
      if (!memoryFull) request.release = holdMemory(request.gib, { class: 'later', ...(request.giveBack ? { giveBack: request.giveBack } : {}) });
      if (!request.release && !memoryFull) full();
      return request.release ? undefined : 'memory';
    }
    // later work running (one short stretch) does not hold back what is asked or played
    const ahead = running.filter((r) => r.cls !== 'later');
    const extra = request.cls === 'extra';
    if (request.render) {
      // an export waits only for work a person waits on (other exports, transcriptions, proxies playback needs); a
      // proxy nobody waits on yet is `later` work (resources.md §1) and never holds one back
      if (ahead.filter((r) => r.render || others.has(r) || rank(r) <= 1).length >= PLACES) return 'capacity';
      request.release = () => {};
      return;
    }
    if (ahead.length >= PLACES || (extra && running.length >= PLACES)) return 'capacity';
    // what a person asked for goes beside an export, in turn; a proxy nobody waits on yet does not slow one
    if (exporting && (extra || rank(request) > 1)) return 'foreground';
    if (request.software && ahead.some((r) => r.software)) return 'software';
    if (busy || (late && (rank(request) > 1 || ahead.length))) return 'foreground';
    if (playing && ahead.length) return 'foreground';
    // Leave CPU time for the Studio and the OS alongside two decode/filter threads per job.
    if (cpus < 4 && ahead.length) return 'cpu';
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
    if (proxy && (disk.get(dir) ?? Infinity) < (ahead.length + 1) * 256 * MIB) return 'disk';
    // A larger request may have failed this pass. Try this one's own claim before using the exception.
    const firstAsked = !proxy && !extra && !ahead.length;
    if (!memoryFull || firstAsked) request.release = holdMemory(request.gib, extra ? { class: 'later', giveBack: () => askBack(request), ask: false } : {});
    if (!request.release && firstAsked && !unanswered()) request.release = reserveChild(Math.round(request.gib * 1024));
    // Other programs fill this computer and may go on doing so, so waiting could last for ever (#2408): one proxy at a
    // time goes on, in the place the device has for background work.
    if (!request.release && proxy && !running.length && deviceShort(request.gib)) request.release = reservePlace('background', Math.round(request.gib * 1024));
    if (!request.release) {
      if (!memoryFull) full();
      return 'memory';
    }
  };
  let blocked = false;
  if (running.length < PLACES) waiting.sort((a, b) => rank(a) - rank(b) || a.since - b.since);
  for (const request of waiting) {
    const why = reason(request);
    if (why) {
      blocked = true;
      if (asking && why === 'memory') continue;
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
  // A render says nothing here as it starts, so extra places are looked at again as well.
  if ((blocked && running.length < PLACES) || running.some((r) => r.cls === 'extra' && !r.askedBack)) retry = setTimeout(wake, 1000);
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
    return await withFfmpegBudget(() =>
      request.work.run({
        signal,
        progress,
        beforeEncode: reenter,
        software: async (run) => {
          request.software = true;
          await reenter();
          return run();
        },
      }),
    );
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

/** Waits for a place for work that is no proxy; resolves with the function that gives it back. */
async function takePlace(request: Request, signal: AbortSignal): Promise<() => void> {
  others.add(request);
  const leave = () => {
    if (!others.delete(request)) return;
    request.release?.();
    wake();
  };
  try {
    await waitForSlot(request, signal);
    signal.throwIfAborted();
  } catch (e) {
    leave();
    throw e;
  }
  return leave;
}

/** A place in the queue for other heavy work a person asked for, beside the proxies: it waits for what a proxy made by
 * hand waits for (a gesture, a free slot, those asked before it), told why through `queued`. Resolves with the function that gives
 * the place back. With `class: 'later'` it is work nobody waits on: it goes after everything else and never beside it,
 * and `giveBack` is how it lets go of its memory early when a more pressing borrowing needs it. With `class: 'extra'` it
 * is a further place for work that has one, to go faster while nothing else wants it: granted after everything that waits,
 * never while the Studio plays, draws under a gesture or renders, and asked for once through `giveBack` when something
 * wants the place or its memory. The work then stops using it as soon as it can. */
export async function holdPlace(o: {
  gib: number;
  signal: AbortSignal;
  queued?: (why: QueueReason) => void;
  class?: 'asked' | 'later' | 'extra';
  giveBack?: () => void;
}): Promise<() => void> {
  const request: Request = {
    work: { dir: '', src: '', manual: (o.class ?? 'asked') === 'asked' },
    gib: o.gib,
    since: Date.now(),
    software: false,
    report: (_done, _total, _stage, why) => why && o.queued?.(why),
    ...(o.class ? { cls: o.class } : {}),
    ...(o.giveBack ? { giveBack: o.giveBack } : {}),
  };
  return takePlace(request, o.signal);
}

/** A place for an export (#3028), among the jobs a person asked for: it waits only for a free place, and for those asked
 * before it, so a job asked between two exports of a queue runs beside the next rather than after the last. It holds
 * no memory here and never waits for the Studio's drawing. Resolves with the function that gives the place back. */
export async function holdRenderPlace(o: { signal: AbortSignal; queued?: (why: QueueReason) => void }): Promise<() => void> {
  const request: Request = {
    work: { dir: '', src: '', manual: true },
    gib: 0,
    since: Date.now(),
    software: false,
    render: true,
    report: (_done, _total, _stage, why) => why && o.queued?.(why),
  };
  return takePlace(request, o.signal);
}

/** `run` (an export) inside its place: asked for first, saying why it waits as a queued job does, and given back however
 * it ends. The asking is a plain step, so the wait runs where the job can be cancelled; the release stops a wait not yet
 * answered and gives back a place already given, whichever the cancel found. */
export const inRenderPlace = <A, R>(run: Effect.Effect<A, RenderError, R>, onFrame?: JobProgress) =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const stop = new AbortController();
      let queued = false;
      const place = holdRenderPlace({ signal: stop.signal, queued: (why) => ((queued = true), onFrame?.(0, 0, 'queued', why)) });
      place.catch(() => {}); // stopped while it waited: nothing to give back
      return { stop, place, queued: () => queued };
    }),
    ({ place, queued }) =>
      Effect.tryPromise({
        try: () => place,
        catch: (e) => new RenderError({ message: e instanceof Error ? e.message : String(e) }),
      }).pipe(
        Effect.flatMap(() => {
          // a job keeps the last stage it was told, so one that waited says it is under way again
          if (queued()) onFrame?.(0, 0, 'encoding');
          return run;
        }),
      ),
    ({ stop, place }) =>
      Effect.sync(() => {
        stop.abort();
        void place.then(
          (leave) => leave(),
          () => {},
        );
      }),
  );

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
