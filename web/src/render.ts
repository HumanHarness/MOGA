// ops/render.ts in the browser (DP9): stills come from the stage page in the tab instead of headless Chromium, and
// videos from the exporter (export.ts: WebCodecs and Web Audio, no ffmpeg). Where the desktop's programs are Effects, here a
// program is a task that runs when given an abort signal, so `render` runs in the foreground or as a job the same way.
import { EventEmitter } from 'events';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import type { Doc } from '../../core/types.ts';
import type { Crop, Encode } from '../../ops/encode.ts';
import type { Project, Target } from '../../ops/project.ts';
import type { SiteCapture, SiteStyle } from '../../ops/sites.ts';
import { StagePage, type Stage, canvasPng, inlineCode, stagePayload, type Theme } from './stage.ts';
import { docPayload, type StagePayload } from './stage-doc.ts';
import { projectBakeKeys } from '../../core/bake-key.ts';
import { bakePictures } from './export-frames.ts';
import { encodeInStages, exportVideo } from './export.ts';
import { mediaStill, probe } from './media.ts';
import { pagesFor } from '../../ops/memory.ts';

export type { Theme };
export type Still = { frame: number; t: number; file: string };
export type Progress = (done: number, total: number) => void;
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
  done: number;
  total: number;
  started: string;
  finished?: string;
  result?: unknown;
  error?: string;
};
/** What a program is here: work that starts when it is given a signal to stop it by. */
type Task<A> = (signal?: AbortSignal) => Promise<A>;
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
  };
};
/** How long a bake's stages stay open with no second to bake. */
const BAKE_IDLE_MS = 15_000;
/** Stages a bake paints with side by side. In Chrome each is a frame of its own process; WebKit (Safari, an iPad) paints
 * every stage on the page's own thread (export.ts sharedThread), so there one. Measured with 烘焙测试 in Chrome 159 on a
 * MacBook Air M3 (kiko-promo-film, 20 s, motion full, scale 0.375): 1 stage 12.5 s, 2 stages 8.5 s, 3 stages 19.4 s
 * (one second stalled 12 s, a slower start: the M3 with 8 GB was out of memory). */
const BAKE_STAGES = 2;
/** WebKit (Safari, an iPad): its stage shares the page's thread, and its H.264 encoder stalls on all but the baseline
 * profile (Mediabunny's note), so it bakes with one stage and encodes here. */
const webKit = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent);
/** Fewer where the memory MOGA may use is short (ops/memory.ts: about 1 GiB a stage). */
const bakeStageCount = () => (webKit ? 1 : pagesFor(BAKE_STAGES, 'stage'));
export class RenderError extends Error {}
/** A bake's stages for one document (Renderer.bakeStages): the first, those open so far, and the bakes using them. */
type Baking = { key: string; first: Promise<Stage>; ready: Stage[]; pages?: Stage[]; dropped: boolean; users: number; idle?: ReturnType<typeof setTimeout> };

// Stills on one stage page, one at a time, kept warm a few seconds for the next: each page is a full-size stage with its
// own fonts, and the library asking a cover of every composition at once opened 25 together (4.2 GB on WebKit, where an
// iPad ends the tab long before); a page opened and closed per still kept growing the tab by about 50 MB a still.
let stillsQueue: Promise<unknown> = Promise.resolve();
function oneAtATime<A>(run: () => Promise<A>): Promise<A> {
  const next = stillsQueue.then(run, run);
  stillsQueue = next.catch(() => {});
  return next;
}
const WARM_MS = 5000;
/** How long a baked second may go without a frame drawn before it fails (bakeSecond). */
const STALL_MS = 30_000;
let warm: Stage | null = null;
/** What the warm page shows: the same document again (the feedback toolbar's still, frame after frame as the playhead
 * steps) is only painted at another frame, not loaded again with all its media, which took about 1.7 s a still on WebKit. */
let warmKey = '';
let cool: ReturnType<typeof setTimeout> | undefined;
async function stillPage(payload: StagePayload, scale: number): Promise<Stage> {
  clearTimeout(cool);
  const key = `${scale}:${JSON.stringify(payload)}`;
  if (warm && key === warmKey) return warm;
  if (warm) {
    try {
      await warm.reload(payload, scale);
      warmKey = key;
      return warm;
    } catch {
      void warm.close();
      warm = null;
    }
  }
  warm = await StagePage.show(payload, { scale });
  warmKey = key;
  return warm;
}
function doneWith(p: Stage) {
  // a page that threw is not handed on
  if (p !== warm || p.errors.length) {
    if (p === warm) {
      warm = null;
      warmKey = '';
    }
    void p.close();
    return;
  }
  cool = setTimeout(() => {
    if (warm === p) {
      warm = null;
      warmKey = '';
    }
    void p.close();
  }, WARM_MS);
}

export class Renderer extends EventEmitter {
  readonly project: Project;
  readonly baseUrl = '';
  constructor(project: Project, _o: { baseUrl?: string } = {}) {
    super();
    this.project = project;
  }
  page(target: Target, theme?: Theme, o: { scale?: number } = {}): Promise<Stage> {
    return StagePage.open(this.project, target, theme, o);
  }
  stills(target: Target, frames: number[], o: { theme?: Theme; outDir: string; scale?: number }): Promise<Still[]> {
    return oneAtATime(() => this.stillsNow(target, frames, o));
  }
  private async stillsNow(target: Target, frames: number[], o: { theme?: Theme; outDir: string; scale?: number }): Promise<Still[]> {
    const p = await stillPage(stagePayload(this.project, target, o.theme), o.scale ?? 0.5);
    try {
      fs.mkdirSync(o.outDir, { recursive: true });
      const out: Still[] = [];
      for (const n of frames) {
        const png = await canvasPng(await p.capture(n));
        const file = path.join(o.outDir, `f${String(n).padStart(5, '0')}${o.theme ? '-' + o.theme : ''}.png`);
        fs.writeFileSync(file, Buffer.from(png));
        out.push({ frame: n, t: n / p.meta.fps, file });
      }
      return out;
    } finally {
      doneWith(p);
    }
  }
  /** Frames of a document made on the spot (a component previewed on its own), with the script errors its page threw. */
  docStills(
    doc: Doc,
    frames: number[],
    o: { theme?: Theme; outDir: string; scale?: number; clip?: { x: number; y: number; w: number; h: number } },
  ): Promise<{ files: Still[]; errors: string[] }> {
    return oneAtATime(() => this.docStillsNow(doc, frames, o));
  }
  private async docStillsNow(doc: Doc, frames: number[], o: { theme?: Theme; outDir: string }): Promise<{ files: Still[]; errors: string[] }> {
    const themed = { ...doc, meta: { ...doc.meta, ...(o.theme ? { theme: o.theme } : {}) } };
    const p = await stillPage(docPayload(this.project, inlineCode(themed, this.project.dir), this.project.tokens()), 0.5);
    try {
      fs.mkdirSync(o.outDir, { recursive: true });
      const files: Still[] = [];
      for (const n of frames) {
        const file = path.join(o.outDir, `f${String(n).padStart(5, '0')}.png`);
        fs.writeFileSync(file, Buffer.from(await canvasPng(await p.capture(n))));
        files.push({ frame: n, t: n / p.meta.fps, file });
      }
      // an error thrown from renderAt reaches the page a moment after the frame
      await new Promise((ok) => setTimeout(ok, 50));
      return { files, errors: [...p.errors] };
    } finally {
      doneWith(p);
    }
  }
  /** A picture or a video's frame at t for look, decoded in the tab where the desktop asks ffmpeg (ops/registry/look.ts). */
  mediaStill(file: string, out: string, o: { t?: number; region?: { x: number; y: number; w: number; h: number }; crop?: boolean } = {}): Promise<string> {
    return mediaStill(file, out, o);
  }
  /** Done with a page from page() (lint's render checks, ops/verify.ts): the tab keeps no warm pages, so it closes. */
  async release(p: Stage): Promise<void> {
    await p.close();
  }
  run<A>(task: Task<A>): Promise<A> {
    return task();
  }
  previewE(): never {
    throw new Error(
      'preview (a draft video and strip of a stretch) is not available on the web. To see a stretch, call look with from/to (a grid of its frames) or t: [a list of times]; to watch it move, render { composition, from, to, quality: "draft" }',
    );
  }
  /** Each item's video, one after another, written where the desktop would write it (.webm where the browser cannot
   * encode H.264). Progress counts frames across all of them. */
  videosE(items: VideoItem[], onFrame?: Progress): Task<VideoResult[]> {
    return async (signal) => {
      const total = items.reduce((n, it) => n + it.options.range.toFrame - it.options.range.fromFrame, 0);
      let before = 0;
      const out: VideoResult[] = [];
      for (const it of items) {
        const { range, theme, scale, fast, encode, alpha, crop } = it.options;
        const r = await exportVideo(this.project, it.target, {
          theme,
          range,
          scale,
          draft: fast,
          reuseFrames: true,
          encode,
          alpha,
          crop,
          signal,
          onProgress: (d) => onFrame?.(before + d, total),
        });
        const file = it.options.out.replace(/\.(mp4|webm|mov)$/, '') + '.' + r.ext;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Buffer.from(await r.blob.arrayBuffer()));
        // read once, so render's check of the file (ffprobe on the desktop) answers what it holds
        await probe(file);
        out.push({
          out: file,
          width: r.width,
          height: r.height,
          fromFrame: range.fromFrame,
          toFrame: range.toFrame,
          frames: r.frames,
          rendered: r.frames - r.cached,
          cached: r.cached,
          seconds: r.seconds,
        });
        before += r.frames;
      }
      return out;
    };
  }
  /** A second of the preview baked (ops/registry/bake.ts): frames [fromFrame, toFrame) drawn by the stage at `scale`,
   * H.264 in an MP4 (a key frame first, no sound) written to `out`; false where this browser encodes no H.264. */
  async bakeSecond(
    target: Target,
    o: {
      theme?: Theme;
      motion?: string;
      scale: number;
      previewScale?: number;
      group?: string;
      expectedKey: string;
      fresh?: boolean;
      fromFrame: number;
      toFrame: number;
      out: string;
      signal?: AbortSignal;
      onFrame?: (done: number) => void;
    },
  ): Promise<boolean> {
    // a stage page that never paints (a web view WebKit holds still: the phone app's engine, out of sight) would hold
    // the bake for ever, and every bake queued after it: a second with no frame drawn for STALL_MS fails instead
    o.signal?.throwIfAborted();
    const compiled = this.project.compiled(target);
    const { segment, frame } = projectBakeKeys(compiled, o.theme ?? compiled.meta.theme ?? 'light', o.motion, o.scale, o.previewScale, o.group);
    if (segment(Math.floor(o.fromFrame / Math.round(compiled.meta.fps))) !== o.expectedKey) return false;
    const stop = new AbortController();
    o.signal?.addEventListener('abort', () => stop.abort(o.signal!.reason), { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stall: (e: Error) => void = () => {};
    const stalled = new Promise<never>((_, no) => (stall = no));
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stop.abort();
        stall(new Error(`no frame drawn in ${STALL_MS / 1000} s: the stage's page is not painting`));
      }, STALL_MS);
    };
    arm();
    let r: Awaited<ReturnType<typeof exportVideo>>;
    const held = this.bakeStages(target, o.theme, o.motion, o.previewScale, o.group);
    let broken = false;
    try {
      const { pages = [] } = await Promise.race([held, stalled]);
      const progress = (d: number) => {
        arm();
        o.onFrame?.(d);
      };
      const range = { fromFrame: o.fromFrame, toFrame: o.toFrame };
      // painted and encoded in the stages, where they can (Chromium): no picture read back; else as an export
      const inStage =
        this.stageEncodes && pages.every((p) => p.encode)
          ? encodeInStages(pages, {
              cache: bakePictures(compiled, this.project.dir, o, 'stage', frame),
              range,
              scale: o.scale,
              signal: stop.signal,
              onProgress: progress,
            })
          : null;
      const encoded = inStage
        ? await Promise.race([
            inStage.catch((e: Error) => {
              if (stop.signal.aborted) throw e;
              console.warn(`bake: the stages could not encode (${e.message}); encoding here instead`);
              this.stageEncodes = false;
              return null;
            }),
            stalled,
          ])
        : null;
      r =
        encoded ??
        (await Promise.race([
          exportVideo(this.project, target, {
            theme: o.theme,
            pages,
            range,
            scale: o.scale,
            silent: true,
            bakePictures: bakePictures(compiled, this.project.dir, o, 'host', frame),
            motion: o.motion,
            encode: { codec: 'h264', keyframe: 1 },
            signal: stop.signal,
            onProgress: progress,
          }),
          stalled,
        ]));
    } catch (e) {
      // a stage stopped mid-frame, stalled or broken is not kept
      broken = true;
      throw e;
    } finally {
      clearTimeout(timer);
      // once held (a stall can win the race before the stages are open)
      void held.then(
        (b) => this.releaseBakeStages(b, broken),
        () => {},
      );
    }
    stop.signal.throwIfAborted();
    if (r.ext !== 'mp4') return false;
    fs.mkdirSync(path.dirname(o.out), { recursive: true });
    fs.writeFileSync(o.out, Buffer.from(await r.blob.arrayBuffer()));
    return true;
  }
  /** Whether the bake's stages encode what they paint (encodeInStages); false once they could not. */
  // not on Android either: there a frame made from a picture the browser painted failed its encoder (stage-capture.ts)
  private stageEncodes = !webKit && !(typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));
  private bakings = new Map<string, Baking>();
  /** The stages a bake paints with, kept from one second to the next while what they show is the same: opening one
   * cost about 0.6 s of each second's bake in the cloud, 7-10 s on a MacBook Air short of memory. The first one bakes as
   * soon as it is open; the others are opened one after another behind it (opened together on that Mac, two took 20 s
   * before the first frame) and join from the next second on. Held until releaseBakeStages. Stages
   * of another document a bake is not using are closed: one set at a time, unless two bakes (another theme, motion or
   * composition: the preview's and a bake asked for) run at once, when each keeps its own; taking the other's (one slot,
   * replaced while a bake waited for its stage) painted the other document (black on an iPad) or a stage it closed. */
  private async bakeStages(target: Target, theme: Theme | undefined, motion: string | undefined, previewScale = 1, group?: string): Promise<Baking> {
    const payload = { ...stagePayload(this.project, target, theme), motion, previewScale, group };
    const key = JSON.stringify(payload);
    let b = this.bakings.get(key);
    if (!b) {
      for (const o of this.bakings.values()) if (!o.users) this.dropBakeStages(o);
      const nb: Baking = { key, first: StagePage.show(payload), ready: [], dropped: false, users: 0 };
      nb.first.catch(() => {});
      // the rest, one at a time behind the first; one that fails to open is left out
      void (async () => {
        try {
          nb.ready.push(await nb.first);
          for (let k = 1; k < bakeStageCount() && !nb.dropped; k++) {
            const s = await StagePage.show(payload);
            if (nb.dropped) void s.close();
            else nb.ready.push(s);
          }
        } catch {}
      })();
      this.bakings.set(key, nb);
      b = nb;
    }
    b.users++;
    clearTimeout(b.idle);
    b.idle = undefined;
    try {
      const first = await b.first;
      b.pages = b.ready.length ? [...b.ready] : [first];
      return b;
    } catch (e) {
      this.releaseBakeStages(b, true);
      throw e;
    }
  }
  /** Done with a bake's stages: closed if broken (stopped mid-frame, stalled), else after BAKE_IDLE_MS with no bake. */
  private releaseBakeStages(b: Baking, broken = false) {
    b.users--;
    if (broken) this.dropBakeStages(b);
    else if (!b.users && !b.dropped) b.idle = setTimeout(() => !b.users && this.dropBakeStages(b), BAKE_IDLE_MS);
  }
  private dropBakeStages(b: Baking) {
    if (this.bakings.get(b.key) === b) this.bakings.delete(b.key);
    if (b.dropped) return;
    b.dropped = true;
    clearTimeout(b.idle);
    void b.first.then(() => Promise.all(b.ready.map((p) => p.close()))).catch(() => {});
  }
  private jobs = new Map<string, Job & { stop: AbortController; finishedP: Promise<void> }>();
  private seq = 0;
  // shape makes the result an answer, end runs once the job has ended (as the desktop's JobRunner)
  start<A>(kind: string, input: unknown, make: (progress: Progress) => Task<A>, o: { shape?: (a: A) => unknown; end?: () => void } = {}): Job {
    const id = `${kind}-${++this.seq}`;
    const stop = new AbortController();
    const job: Job = { id, kind, input, status: 'running', done: 0, total: 0, started: new Date().toISOString() };
    const emit = () => this.emit('job', { ...job });
    const task = make((done, total) => {
      job.done = done;
      job.total = total;
      emit();
    });
    const finishedP = task(stop.signal)
      .then(
        (result) => void Object.assign(job, { status: 'done', result: o.shape ? o.shape(result) : result }),
        (e: unknown) =>
          void Object.assign(job, stop.signal.aborted ? { status: 'cancelled' } : { status: 'failed', error: (e as Error)?.message ?? String(e) }),
      )
      .then(() => {
        try {
          o.end?.();
        } catch {}
        job.finished = new Date().toISOString();
        emit();
      });
    this.jobs.set(id, Object.assign(job, { stop, finishedP }));
    emit();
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
  /** A website taken as a reference (add_site): a tab cannot open another site, so this site's Worker opens it on
   * Cloudflare's browsers (worker.ts capture) and the pictures are kept here as the desktop keeps them. */
  async site(url: string, outDir: string): Promise<SiteCapture> {
    const res = await fetch(`${location.origin}/capture`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
    const body = (await res.json().catch(() => ({}))) as { error?: string; url: string; title: string; style: SiteStyle; shots: Record<string, string> };
    if (!res.ok) throw new Error(body.error ?? `capturing ${url} failed (${res.status})`);
    fs.mkdirSync(outDir, { recursive: true });
    const shots: Record<string, string> = {};
    for (const [k, b64] of Object.entries(body.shots)) {
      shots[k] = path.join(outDir, `${k}.png`);
      fs.writeFileSync(shots[k], Buffer.from(b64, 'base64'));
    }
    return { url: body.url, title: body.title, style: body.style, shots };
  }
}

export { contactSheet, lookSheet } from './sheet.ts';
