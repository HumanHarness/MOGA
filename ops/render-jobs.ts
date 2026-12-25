// Render jobs: a render, a preview or other long work (`work`) started for a long-lived server (MCP, HTTP) that the caller follows with jobs and
// stops with cancel. cancel() interrupts the job; its scopes close every page and kill every encoder it opened.
// Progress is emitted as 'job' events (the HTTP server streams them).
import { coded, errorCode } from '../core/error-code.ts';
import { EventEmitter } from 'node:events';
import { Effect, Data, Fiber, Exit, Cause } from 'effect';
// a page past a job's first waits while the device is short of memory (ops/memory.ts)
export { roomFor } from './memory.ts';

export class RenderError extends Data.TaggedError('RenderError')<{ message: string } & Pick<Job, 'code' | 'args'>> {}
export type Progress = (done: number, total: number) => void;

export type JobStatus = 'running' | 'done' | 'failed' | 'cancelled';
export type JobStage = 'queued' | 'probing' | 'encoding' | 'validating' | 'fetching' | 'transcribing';
/** What a job waits for. `background`: the web version's tab, which paints no `<Html>` layer until it is in front. */
export type QueueReason = 'capacity' | 'memory' | 'cpu' | 'disk' | 'foreground' | 'software' | 'background';
export type JobProgress = (done: number, total: number, stage?: JobStage, reason?: QueueReason) => void;
export type Job = {
  code?: import('../core/error-code.ts').ErrorCode;
  args?: Record<string, string>;
  id: string;
  kind: string;
  input: unknown;
  status: JobStatus;
  saved?: false;
  done: number;
  total: number;
  stage?: JobStage;
  reason?: string;
  started: string;
  finished?: string;
  result?: unknown;
  error?: string;
};

/** p, or a failure with why once ms have passed without it. */
export const within = <A>(ms: number, p: Promise<A>, why: string): Promise<A> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(why)), ms)))]).finally(() => clearTimeout(timer));
};

/** Once an encoder's input has drained, so it takes the next frame: at once a failure with what it said when it stopped
 * (it refused the frames, say), which never drains; or a failure saying so once ms have passed. */
export const drained = (
  ff: { stdin: NodeJS.WritableStream; finished: Promise<{ code: number | null; stderr: string }> },
  ms: number,
  where: string,
): Promise<unknown> =>
  within(
    ms,
    Promise.race([
      new Promise((res) => ff.stdin.once('drain', res)),
      ff.finished.then(({ code, stderr }) => {
        throw new Error(`ffmpeg stopped at ${where} (exit ${code}): ${stderr.trim() || 'no message'}`);
      }),
    ]),
    `ffmpeg took no frame for ${ms / 1000} s (at ${where})`,
  );

type RunningJob = {
  snapshot: Job;
  fiber?: Fiber.Fiber<unknown, unknown>;
  finished: Promise<void>;
  runners: Set<JobRunner>;
  cancelled?: boolean;
};

/** Every job running in this process, whichever project's: what the shared serve does not leave (server/shared-serve.ts). */
const atWork = new Set<Job>();
export const jobsRunning = () => atWork.size;
/** Set by a serve that hands over to a newer one: it finishes the jobs it has and takes no more. */
export const jobGate: { closed: () => boolean } = { closed: () => false };

export class JobRunner extends EventEmitter<{ job: [Job] }> {
  private jobs = new Map<string, RunningJob>();
  private seq = 0;

  // shape makes the result an answer (paths relative to the project, say); end runs once the job has ended, however.
  start<A>(
    kind: string,
    input: unknown,
    make: (progress: JobProgress) => Effect.Effect<A, RenderError>,
    o: { id?: string; stage?: JobStage; shape?: (a: A) => unknown; end?: (status: JobStatus, explicitlyCancelled: boolean) => void } = {},
  ): Job {
    if (jobGate.closed()) throw coded('serve/updating', {}, 'MOGA is being updated: try again in a moment');
    const id = o.id ?? `${kind}-${++this.seq}`;
    const job: Job = { id, kind, input, status: 'running', done: 0, total: 0, started: new Date().toISOString() };
    if (o.stage) job.stage = o.stage;
    atWork.add(job);
    const runners = new Set<JobRunner>([this]);
    const emit = () => {
      for (const runner of runners) runner.emit('job', { ...job });
    };
    const fiber = Effect.runFork(
      make((done, total, stage, reason) => {
        if (job.status !== 'running') return;
        job.done = done;
        job.total = total;
        if (stage) job.stage = stage;
        if (reason) job.reason = reason;
        else delete job.reason;
        emit();
      }),
    );
    const finished = Effect.runPromise(Fiber.await(fiber)).then(async (exit) => {
      if (Exit.isSuccess(exit)) {
        try {
          Object.assign(job, { status: 'done', result: o.shape ? await o.shape(exit.value) : exit.value });
        } catch (error) {
          Object.assign(job, { status: 'failed', ...errorCode(error), error: error instanceof Error ? error.message : String(error) });
        }
      } else if (Cause.hasInterruptsOnly(exit.cause)) job.status = 'cancelled';
      else {
        const error = Cause.squash(exit.cause);
        Object.assign(job, { status: 'failed', ...errorCode(error), error: String((error as Error)?.message ?? Cause.pretty(exit.cause)) });
      }
      job.finished = new Date().toISOString();
      atWork.delete(job);
      delete running.fiber;
      delete job.reason;
      try {
        o.end?.(job.status, !!running.cancelled);
      } catch {}
      emit();
      runners.clear();
    });
    const running: RunningJob = { snapshot: job, fiber, runners, finished };
    this.jobs.set(id, running);
    emit();
    return this.describe(id);
  }
  /** A job whose work is a promise, not an Effect (work beside rendering: a transcription, ops/speech/): cancel aborts
   * the signal it is handed, and the job fails with the error it throws. */
  work<A>(
    kind: string,
    input: unknown,
    run: (signal: AbortSignal, progress: JobProgress, write: (run: () => void) => void) => Promise<A>,
    o: { shape?: (a: A) => unknown; end?: (status: JobStatus) => void } = {},
  ): Job {
    const message = (e: unknown) => new RenderError({ ...errorCode(e), message: e instanceof Error ? e.message : String(e) });
    return this.start(kind, input, (progress) => Effect.tryPromise({ try: (signal) => run(signal, progress, (fn) => fn()), catch: message }), o);
  }
  /** Windows asking for the same work follow one job, with the same id, events and cancellation. */
  follow(owner: JobRunner, id: string): Job {
    const job = owner.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    if (!job.runners.has(this) && job.snapshot.status === 'running') {
      job.runners.add(this);
      this.jobs.set(id, job);
      this.emit('job', this.describe(id));
    }
    return this.describe(id);
  }
  describe(id: string): Job {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    return { ...job.snapshot };
  }
  list(): Job[] {
    return [...this.jobs.keys()].map((id) => this.describe(id));
  }
  async wait(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    await job.finished;
    return this.describe(id);
  }
  async cancel(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    if (job.fiber) {
      job.cancelled = true;
      await Effect.runPromise(Fiber.interrupt(job.fiber));
    }
    return this.wait(id);
  }
  protected async stopJobs(): Promise<void> {
    const stops = [];
    for (const job of this.jobs.values()) {
      if (!job.fiber || !job.runners.has(this)) continue;
      if (job.runners.size > 1) job.runners.delete(this);
      else stops.push(Effect.runPromise(Fiber.interrupt(job.fiber)), job.finished);
    }
    await Promise.all(stops);
  }
}
