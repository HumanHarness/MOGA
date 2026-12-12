// Render jobs: a render or preview started for a long-lived server (MCP, HTTP) that the caller follows with jobs and
// stops with cancel. cancel() interrupts the job; its scopes close every page and kill every encoder it opened.
// Progress is emitted as 'job' events (the HTTP server streams them).
import { EventEmitter } from 'node:events';
import { Effect, Data, Fiber, Exit, Cause } from 'effect';
// a page past a job's first waits while the device is short of memory (ops/memory.ts)
export { roomFor } from './memory.ts';
// a job's pages come from the process's one memory pool, shared with any render, bake or capture beside it
export { leasePages } from './memory-lease.ts';

export class RenderError extends Data.TaggedError('RenderError')<{ message: string }> {}
export type Progress = (done: number, total: number) => void;

export type JobStatus = 'running' | 'done' | 'failed' | 'cancelled';
export type Job = {
  id: string;
  kind: string;
  input: unknown;
  status: JobStatus;
  done: number;
  total: number;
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

export class JobRunner extends EventEmitter<{ job: [Job] }> {
  jobs = new Map<string, Job & { fiber: Fiber.Fiber<unknown, unknown> }>();
  private seq = 0;

  // shape makes the result an answer (paths relative to the project, say); end runs once the job has ended, however.
  start<A>(
    kind: string,
    input: unknown,
    make: (progress: Progress) => Effect.Effect<A, RenderError>,
    o: { shape?: (a: A) => unknown; end?: () => void } = {},
  ): Job {
    const id = `${kind}-${++this.seq}`;
    const job: Job = { id, kind, input, status: 'running', done: 0, total: 0, started: new Date().toISOString() };
    const emit = () => this.emit('job', { ...job });
    const fiber = Effect.runFork(
      make((done, total) => {
        job.done = done;
        job.total = total;
        emit();
      }),
    );
    this.jobs.set(id, Object.assign(job, { fiber }) as Job & { fiber: Fiber.Fiber<unknown, unknown> });
    Effect.runPromise(Fiber.await(fiber)).then((exit) => {
      try {
        o.end?.();
      } catch {}
      if (Exit.isSuccess(exit)) Object.assign(job, { status: 'done', result: o.shape ? o.shape(exit.value) : exit.value });
      else if (Cause.hasInterruptsOnly(exit.cause)) job.status = 'cancelled';
      else Object.assign(job, { status: 'failed', error: String((Cause.squash(exit.cause) as Error)?.message ?? Cause.pretty(exit.cause)) });
      job.finished = new Date().toISOString();
      emit();
    });
    emit();
    return this.describe(id);
  }
  describe(id: string): Job {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    const { fiber: _f, ...rest } = job;
    return rest;
  }
  list(): Job[] {
    return [...this.jobs.keys()].map((id) => this.describe(id));
  }
  async wait(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    await Effect.runPromise(Fiber.await(job.fiber));
    await new Promise((r) => setImmediate(r)); // let the status update land
    return this.describe(id);
  }
  async cancel(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    if (job.status === 'running') await Effect.runPromise(Fiber.interrupt(job.fiber));
    return this.wait(id);
  }
  protected async stopJobs(): Promise<void> {
    for (const job of this.jobs.values()) if (job.status === 'running') await Effect.runPromise(Fiber.interrupt(job.fiber));
  }
}
