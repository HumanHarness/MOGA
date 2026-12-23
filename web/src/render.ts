// ops/render.ts in the browser (DP9): the jobs a render runs as, and what the renderer is asked for beside drawing;
// stills and videos are the engine's (engine-draw.ts EngineRenderer). Where the desktop's programs are Effects, here a
// program is a task that runs when given an abort signal, so `render` runs in the foreground or as a job the same way.
import { saveBackground } from './background-save.ts';
import type { Look } from '../../ops/input-look.ts';
import { EventEmitter } from 'events';
import type { Crop, Encode } from '../../ops/encode.ts';
import type { Project, Target } from '../../ops/project.ts';
import type { JobProgress } from '../../ops/render-jobs.ts';
import { mediaStill } from './media.ts';

export type Theme = 'light' | 'dark';
export type Still = { frame: number; t: number; file: string; missing?: string[] };
export type Progress = JobProgress;
export type VideoResult = {
  out: string;
  width?: number;
  height?: number;
  fromFrame: number;
  toFrame: number;
  frames: number;
  rendered: number;
  cached: number;
  seconds: number;
};
export type JobStatus = 'running' | 'done' | 'failed' | 'cancelled';
export type Job = {
  id: string;
  kind: string;
  input: unknown;
  status: JobStatus;
  saved?: false;
  done: number;
  total: number;
  started: string;
  finished?: string;
  result?: unknown;
  error?: string;
};
/** What a program is here: work that starts when it is given a signal to stop it by. */
type Write = (run: () => void) => void;
type Task<A> = (signal?: AbortSignal, write?: Write) => Promise<A>;
type VideoItem = {
  target: Target;
  options: {
    out: string;
    theme?: Theme;
    range: { fromFrame: number; toFrame: number };
    scale?: number;
    fast?: boolean;
    encode?: Encode;
    alpha?: boolean;
    crop?: Crop;
    /** a display and view to draw through: only the desktop's engine does (web/src/engine-draw.ts refuses it) */
    view?: unknown;
  };
};
export class RenderError extends Error {}

export class Renderer extends EventEmitter {
  readonly project: Project;
  readonly baseUrl = '';
  /** No page laid out by the browser to measure (page): lint checks the data alone (ops/verify.ts). */
  readonly noPages = true;
  constructor(project: Project, _o: { baseUrl?: string } = {}) {
    super();
    this.project = project;
  }
  /** A page laid out by the browser, which some checks read (lint's render checks, elements_at, profile): the tab has
   * none, as the engine draws every composition. */
  page(_target: Target, _theme?: Theme): Promise<never> {
    return Promise.reject(new Error('this reads the page of a composition in JSON, which the web version does not draw'));
  }
  /** Drawn by the engine (web/src/engine-draw.ts EngineRenderer). */
  stills(_target: Target, _frames: number[], _o: { theme?: Theme; outDir: string; scale?: number; width?: number }): Promise<Still[]> {
    return Promise.reject(new Error('stills are drawn by EngineRenderer'));
  }
  /** A picture or a video's frame at t for look, decoded in the tab where the desktop asks ffmpeg (ops/registry/look.ts). */
  mediaStill(
    file: string,
    out: string,
    o: { look?: Look; t?: number; region?: { x: number; y: number; w: number; h: number }; crop?: boolean } = {},
  ): Promise<string> {
    return mediaStill(file, out, o);
  }
  async release(_page: never): Promise<void> {}
  run<A>(task: Task<A>): Promise<A> {
    return task();
  }
  previewE(): never {
    throw new Error(
      'preview (a draft video and strip of a stretch) is not available on the web. To see a stretch, call look with from/to (a grid of its frames) or t: [a list of times]; to watch it move, render { composition, from, to, quality: "draft" }',
    );
  }
  /** Each item's video, one after another: drawn by the engine (EngineRenderer). */
  videosE(_items: VideoItem[], _onFrame?: Progress): Task<VideoResult[]> {
    return () => Promise.reject(new Error('videos are drawn by EngineRenderer'));
  }
  private jobs = new Map<string, Job & { stop: AbortController; finishedP: Promise<void> }>();
  private seq = 0;
  // shape makes the result an answer, end runs once the job has ended (as the desktop's JobRunner)
  start<A>(kind: string, input: unknown, make: (progress: Progress) => Task<A>, o: { shape?: (a: A) => unknown; end?: () => void } = {}): Job {
    const id = `${kind}-${++this.seq}`;
    const stop = new AbortController();
    const job: Job = { id, kind, input, status: 'running', done: 0, total: 0, started: new Date().toISOString() };
    const emit = () => this.emit('job', { ...job });
    const task = make((done, total, stage, reason) => {
      if (job.status !== 'running') return;
      Object.assign(job, { done, total, ...(stage ? { stage } : {}), reason });
      emit();
    });
    const finishedP = (async () => {
      const save = saveBackground();
      let outcome: Pick<Job, 'status' | 'result' | 'error'>;
      try {
        const result = await task(stop.signal, save.write);
        outcome = { status: 'done', result: o.shape ? o.shape(result) : result };
      } catch (e) {
        outcome = stop.signal.aborted ? { status: 'cancelled' } : { status: 'failed', error: (e as Error)?.message ?? String(e) };
      }
      // A second request for this output follows the same job while the mirror closes.
      if (!(await save.finish())) job.saved = false;
      Object.assign(job, outcome, { finished: new Date().toISOString() });
      try {
        o.end?.();
      } catch {}
      emit();
    })();
    this.jobs.set(id, Object.assign(job, { stop, finishedP }));
    emit();
    return this.describe(id);
  }
  /** A job whose work is a promise (ops/render-jobs.ts work): cancel aborts its signal. */
  work<A>(
    kind: string,
    input: unknown,
    run: (signal: AbortSignal, progress: Progress, write: Write) => Promise<A>,
    o: { shape?: (a: A) => unknown; end?: () => void } = {},
  ): Job {
    return this.start(
      kind,
      input,
      (progress) =>
        (signal, write = (fn) => fn()) =>
          run(signal ?? new AbortController().signal, progress, write),
      o,
    );
  }
  /** A tab has one window and so one runner: a job asked for again is the same job. */
  follow(_owner: unknown, id: string): Job {
    return this.describe(id);
  }
  describe(id: string): Job {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    const { stop: _s, finishedP: _f, ...rest } = job;
    return rest;
  }
  list(): Job[] {
    return [...this.jobs.keys()].map((id) => this.describe(id));
  }
  async wait(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    await job.finishedP;
    return this.describe(id);
  }
  async cancel(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`job "${id}" not found`);
    if (job.status === 'running') job.stop.abort();
    return this.wait(id);
  }
  async close(): Promise<void> {}
}

export { contactSheet, lookSheet } from './sheet.ts';
