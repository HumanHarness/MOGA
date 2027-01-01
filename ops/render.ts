// The renderer of a project: its videos, stills and quick looks, and the jobs that make them (DP4). MOGA's engine draws
// them: a subclass says how, on the desktop (ops/engine-draw.ts) and in the tab (web/src/engine-draw.ts).
//
// Effect is used here and in the modules it drives (the design lint enforces it): a job's processes and files are
// acquired in the job's scope and released when it ends, fails or is cancelled.
import path from 'node:path';
import { Cause, Effect, Exit } from 'effect';
import type { Range } from '../core/types.ts';
import type { SoundReport } from '../core/sound-track.ts';
import { stripFrames, type Crop, type Encode } from './encode.ts';
import { type Project, type Target } from './project.ts';
import { connectProxies } from './proxy-service.ts';
import { JobRunner, RenderError, type JobProgress, type Progress } from './render-jobs.ts';
import { inRenderPlace } from './proxy-jobs.ts';
// the contact sheet and look's sheet (the tab's are web/src/sheet.ts)
import { contactSheet, type Still } from './sheet.ts';
export { contactSheet, lookSheet, type Still } from './sheet.ts';
export { RenderError };
export type { Job, JobStatus, Progress } from './render-jobs.ts';

export type Theme = 'light' | 'dark';
/** A display and view of the project's config the engine draws the finished frame through (moga-gpu `--view`,
 * ops/colour-views.ts deliveryFor): the config file, the working space it starts in, and the view's fingerprint. */
export type EngineView = { config: string; from: string; display: string; view: string; fingerprint: string };
export type StillOptions = {
  outDir: string;
  scale?: number;
  width?: number;
  transparent?: boolean;
  view?: EngineView;
  /** Where a TSX composition's own files are read, when not the project's folder: an earlier version of them
   * (engine-history.ts versionFolder). Its media stays the project's. */
  sources?: string;
};
export type VideoResult = {
  out: string;
  /** The video's size in pixels. */
  width?: number;
  height?: number;
  fromFrame: number;
  toFrame: number;
  frames: number;
  rendered: number;
  cached: number;
  seconds: number;
  /** What drew it, where that is the processor: no graphics card could be used, and it took many times longer. */
  processor?: string;
  /** The sound's loudness as written (docs/decisions/media.md#loudness), with a warning over 0 dBTP; none without sound. */
  sound?: SoundReport;
  missing?: string[]; // files its `<Html>` pages name that the project does not have
};
/** An export that was cut off, as `unfinished_exports` answers it: what is made of it, and what render was asked for. */
export type Unfinished = {
  id: string;
  out: string;
  composition: string;
  input: unknown;
  started: string;
  done: number;
  total: number;
  bytes: number;
};
export type PreviewResult = {
  fromFrame: number;
  toFrame: number;
  frames: number;
  seconds: number;
  video?: string;
  strip?: string;
  rendered?: number;
  cached?: number;
};
export type VideoOptions = {
  out: string;
  range: Range;
  scale?: number;
  fast?: boolean;
  encode?: Encode;
  /** Frames captured with their transparency (PNG) and encoded with it: the codec must be one of ALPHA_CODECS. */
  alpha?: boolean;
  /** Only this part of the frame (composition pixels, before scale). */
  crop?: Crop;
  /** Only this element and what it holds is drawn, where it stands in the film (the engine's, a TSX composition). */
  solo?: string;
  /** drawn through a display and view (the engine's, a TSX composition) */
  view?: EngineView;
  onFrame?: Progress;
  /** What render was asked for, where the export is kept as it goes and gone on with after it is cut off
   * (ops/export-run.ts): the same words find it again. `unfinished` says what to do with one that is there: go on with it
   * though the composition has changed since, as it was then, or start over. `seconds` is how much work each part holds, the engine's own choice by default. A preview
   * is not kept. */
  kept?: { input: unknown; unfinished?: 'continue' | 'restart'; seconds?: number };
};

/** What a renderer without an engine (the Hub's) answers when it is asked for frames. */
const NO_ENGINE = 'there is no engine here to draw this';

export class Renderer extends JobRunner {
  project: Project;
  private detachProxies: () => void;
  constructor(project: Project) {
    super();
    this.project = project;
    this.detachProxies = connectProxies(this, project.dir);
  }
  /** The project's exports that were cut off and can be gone on with. */
  unfinished(): Unfinished[] | Promise<Unfinished[]> {
    return [];
  }
  dropUnfinished(id: string): void | Promise<void> {
    throw new Error(`no unfinished export "${id}"`);
  }
  // ---------------------------------------------------------------- programs (Effect)
  /** Several videos one after another (every language of a composition, say); progress counts frames across all of them. */
  // Each export first takes a place among the heavy jobs a person asked for, in turn, so a transcription asked between
  // two exports runs beside the next instead of after the last (#3028); the tab's renderer has no such queue.
  videosE(items: { target: Target; options: VideoOptions }[], onFrame?: JobProgress): Effect.Effect<VideoResult[], RenderError> {
    const sizes = items.map(({ options }) => options.range.toFrame - options.range.fromFrame);
    const total = sizes.reduce((a, b) => a + b, 0);
    return inRenderPlace(
      Effect.forEach(
        items,
        ({ target, options }, k) => {
          const base = sizes.slice(0, k).reduce((a, b) => a + b, 0);
          return this.videoE(target, { ...options, onFrame: onFrame && ((done, of) => onFrame(base + Math.round((done / of) * sizes[k]!), total)) });
        },
        { concurrency: 1 },
      ),
      onFrame,
    );
  }

  /** A video of a range. Drawn by MOGA's engine, on the desktop (ops/engine-draw.ts) and in the tab (web/src/engine-draw.ts). */
  videoE(_target: Target, _o: VideoOptions): Effect.Effect<VideoResult, RenderError> {
    return Effect.fail(new RenderError({ message: NO_ENGINE }));
  }
  /** A PNG per frame number, transparent where the composition paints nothing, drawn as videoE is. */
  stillsE(_target: Target, _frames: number[], _o: StillOptions): Effect.Effect<Still[], RenderError> {
    return Effect.fail(new RenderError({ message: NO_ENGINE }));
  }

  // A quick look at a range: a small fast-encoded MP4 plus a strip of frames, side by side in outDir.
  previewE(
    target: Target,
    o: { range: Range; scale: number; strip: number; video: boolean; outDir: string; name: string; onFrame?: Progress },
  ): Effect.Effect<PreviewResult, RenderError> {
    return Effect.gen({ self: this }, function* () {
      const t0 = Date.now();
      const out: PreviewResult = { fromFrame: o.range.fromFrame, toFrame: o.range.toFrame, frames: o.range.frames, seconds: 0 };
      if (o.video) {
        const v = yield* this.videoE(target, {
          out: path.join(o.outDir, o.name + '.mp4'),
          range: o.range,
          scale: o.scale,
          fast: true,
          onFrame: o.onFrame,
        });
        Object.assign(out, { video: v.out, rendered: v.rendered, cached: v.cached });
      }
      if (o.strip) {
        const frames = stripFrames(o.range, o.strip);
        const files = yield* this.stillsE(target, frames, { outDir: path.join(o.outDir, 'tmp', o.name), scale: Math.min(o.scale, 0.25) });
        out.strip = yield* Effect.tryPromise({
          try: (signal) => contactSheet(files, path.join(o.outDir, o.name + '-strip.png'), Math.min(frames.length, 6), signal),
          catch: (e) => new RenderError({ message: String(e) }),
        });
      }
      out.seconds = +((Date.now() - t0) / 1000).toFixed(1);
      return out;
    });
  }

  // ---------------------------------------------------------------- promise API (used by operations; a signal interrupts)
  async run<A>(effect: Effect.Effect<A, RenderError>, signal?: AbortSignal): Promise<A> {
    const exit = await Effect.runPromiseExit(effect, { signal });
    if (Exit.isSuccess(exit)) return exit.value;
    const e = Cause.squash(exit.cause);
    throw e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e));
  }
  video(target: Target, o: VideoOptions): Promise<VideoResult> {
    return this.run(this.videoE(target, o));
  }
  stills(target: Target, frames: number[], o: StillOptions): Promise<Still[]> {
    return this.run(this.stillsE(target, frames, o));
  }

  async close(): Promise<void> {
    this.detachProxies();
    await this.stopJobs();
  }
}
