// ops/render.ts in the browser (DP9): the jobs a render runs as, and what the renderer is asked for beside drawing;
// stills and videos are the engine's (engine-draw.ts EngineRenderer). Where the desktop's programs are Effects, here a
// program is a task that runs when given an abort signal, so `render` runs in the foreground or as a job the same way.
import { saveBackground } from './background-save.ts';
import type { Look } from '../../ops/input-look.ts';
import { EventEmitter } from 'events';
import fs from 'node:fs';
import path from 'node:path';
import type { DisplayView } from '../../core/project-colour.ts';
import type { Range } from '../../core/types.ts';
import { stripFrames, type Crop, type Encode } from '../../ops/encode.ts';
import type { PreviewResult } from '../../ops/render.ts';
import type { Project, Target } from '../../ops/project.ts';
import type { JobProgress } from '../../ops/render-jobs.ts';
import { mediaStill, probe } from './media.ts';
import { contactSheet } from './sheet.ts';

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
/** A video's file, and what is said of it. */
export type Film = { bytes: Uint8Array; result: VideoResult };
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
    /** the id of the one element drawn, without sound (ops/tsx-alone.ts) */
    solo?: string;
    /** a display and view of the project's colour configuration to draw through */
    view?: DisplayView;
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
  /** A quick look at a range, as ops/render.ts previewE: a small draft video and a strip of its frames, in outDir. */
  previewE(
    target: Target,
    o: { range: Range; theme?: Theme; scale: number; strip: number; video: boolean; outDir: string; name: string; onFrame?: Progress },
  ): Task<PreviewResult> {
    return async (signal, write) => {
      const t0 = performance.now();
      const { fromFrame, toFrame, frames } = o.range;
      const out: PreviewResult = { fromFrame, toFrame, frames, seconds: 0 };
      if (o.video) {
        const options = { out: path.join(o.outDir, o.name + '.mp4'), theme: o.theme, range: o.range, scale: o.scale, fast: true };
        const [v] = await this.videosE([{ target, options }], o.onFrame)(signal, write);
        Object.assign(out, { video: v!.out, rendered: v!.rendered, cached: v!.cached });
      }
      if (o.strip) {
        const at = stripFrames(o.range, o.strip);
        // as wide as the sheet's tiles (contactSheet)
        const stills = await this.stills(target, at, { theme: o.theme, outDir: path.join(o.outDir, 'tmp', o.name), width: 480 });
        signal?.throwIfAborted();
        out.strip = await contactSheet(stills, path.join(o.outDir, o.name + '-strip.png'), Math.min(at.length, 6), write);
      }
      out.seconds = +((performance.now() - t0) / 1000).toFixed(1);
      return out;
    };
  }
  /** One item's video, drawn by the engine (EngineRenderer) and not written yet. */
  film(_item: VideoItem, _signal?: AbortSignal, _onFrame?: Progress): Promise<Film> {
    return Promise.reject(new Error('videos are drawn by EngineRenderer'));
  }
  /** Each item's video, one after another; progress counts frames across all of them. A file is written through the
   * job's `write`, so the job knows it as its own and says it is done once the browser's storage holds it. */
  videosE(items: VideoItem[], onFrame?: Progress): Task<VideoResult[]> {
    return async (signal, write = (run) => run()) => {
      const total = items.reduce((n, it) => n + it.options.range.toFrame - it.options.range.fromFrame, 0);
      let before = 0;
      const out: VideoResult[] = [];
      for (const it of items) {
        const { bytes, result } = await this.film(it, signal, onFrame && ((done, _, stage, why) => onFrame(before + done, total, stage, why)));
        const file = result.out;
        write(() => {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, bytes);
        });
        // read once, so render's check of the file (ffprobe on the desktop) answers what it holds
        await probe(file);
        out.push(result);
        before += it.options.range.toFrame - it.options.range.fromFrame;
      }
      return out;
    };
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
