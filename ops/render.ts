// Headless render pipeline (DP4). No display, no GPU.
//
// Effect is used here, and only here (the design lint enforces it): this is where processes, pages, temp
// files, parallel workers and cancellation live. Every resource a job opens (a stage page, an ffmpeg process)
// is acquired in the job's scope and released when the job ends, fails or is cancelled.
//
// Pipeline for a video:  range → frame keys → cache lookup → render missing frames on N pages → encode.
// A frame's cache key hashes what is on screen at that frame (the live scenes' content, scene-local time,
// transition state), the theme, the pixel scale and the stage code. Editing one scene re-renders only the
// frames where that scene is visible; moving a scene in time reuses its frames.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { Browser, Page } from 'playwright';
import { Effect, Data, Fiber, Exit, Cause, Schedule, Scope } from 'effect';
import { createStageHandler, listen } from './stage-server.ts';
import { MG, REPO, type Project, type Target } from './project.ts';
import type { SiteCapture, SiteSection, SiteStyle } from './sites.ts';
import type { Compiled, CompiledScene, Range, Sound } from '../core/types.ts';

export class RenderError extends Data.TaggedError('RenderError')<{ message: string }> {}

export type Theme = 'light' | 'dark';
export type StagePage = Page & { errors: string[] };
export type Still = { frame: number; t: number; file: string };
export type VideoResult = { out: string; fromFrame: number; toFrame: number; frames: number; rendered: number; cached: number; seconds: number };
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
export type Progress = (done: number, total: number) => void;
export type VideoOptions = { out: string; workers?: number; theme?: Theme; range?: Range; scale?: number; fast?: boolean; onFrame?: Progress };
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
type Encoder = ChildProcessWithoutNullStreams & { finished: Promise<{ code: number | null; stderr: string }> };

const CACHE_VERSION = 1;
const STAGE_FILES = [
  'runtime/stage.html',
  'runtime/runtime.ts',
  'runtime/protocol.ts',
  'core/core.ts',
  'vendor/m3e-kit/m3e-elements.js',
  'vendor/m3e-kit/m3e-elements.css',
];
let stageHash: string | undefined;
const stageCodeHash = () =>
  (stageHash ??= crypto
    .createHash('sha1')
    .update(STAGE_FILES.map((f) => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\0'))
    .digest('hex'));
const sha1 = (v: unknown) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex');
const attempt = <A>(what: string, f: () => Promise<A>) =>
  Effect.tryPromise({ try: f, catch: (e) => new RenderError({ message: `${what}: ${(e as Error)?.message || e}` }) });

// What a scene paints, without where it sits on the timeline.
const sceneKey = (s: CompiledScene) => {
  const { start: _a, end: _b, startFrame: _c, endFrame: _d, index: _e, ...paint } = s;
  return paint;
};

// A video layer's frames come from its clip, so a frame's key also names the clip's size and age (a clip replaced
// under the same name renders again).
const footageStamp = (dir: string | undefined, s: CompiledScene) =>
  s.layers
    .filter((l) => l.type === 'video')
    .map((l) => {
      const f = dir && path.resolve(dir, String(l.props.src ?? '').replace(/^\//, ''));
      const st = f && fs.existsSync(f) ? fs.statSync(f) : null;
      return st ? `${st.size}-${Math.round(st.mtimeMs)}` : '';
    });

// The composition's sounds, mixed under a rendered stretch [from, from + len) seconds of the video, as AAC.
function mixSounds(dir: string, video: string, sounds: Sound[], from: number, len: number) {
  const inputs: string[] = [];
  const chains: string[] = [];
  sounds.forEach((s, i) => {
    const f = path.resolve(dir, s.src.replace(/^\//, ''));
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = (s.at ?? 0) - from;
    const skip = (s.in ?? 0) + Math.max(0, -at);
    const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
    if (!(dur > 0) || at >= len) return;
    inputs.push('-i', f);
    const k = inputs.length / 2 - 1;
    const f2: string[] = [`atrim=start=${skip.toFixed(3)}${Number.isFinite(dur) ? ':duration=' + dur.toFixed(3) : ''}`, 'asetpts=PTS-STARTPTS'];
    if (s.fadeIn) f2.push(`afade=t=in:d=${s.fadeIn}`);
    if (s.fadeOut && Number.isFinite(dur)) f2.push(`afade=t=out:st=${Math.max(0, dur - s.fadeOut).toFixed(3)}:d=${s.fadeOut}`);
    f2.push(`volume=${s.volume ?? 1}`, `adelay=${Math.round(Math.max(0, at) * 1000)}:all=1`);
    chains.push(`[${k + 1}:a]${f2.join(',')}[a${i}]`);
  });
  if (!chains.length) return;
  const labels = chains.map((c) => c.slice(c.lastIndexOf('[')));
  const graph = [...chains, `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,atrim=duration=${len.toFixed(3)}[mix]`].join(';');
  const tmp = video.replace(/\.mp4$/, '') + '.sound.mp4';
  const p = spawnSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    video,
    ...inputs,
    '-filter_complex',
    graph,
    '-map',
    '0:v',
    '-map',
    '[mix]',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-shortest',
    tmp,
  ]);
  if (p.status) throw new Error('ffmpeg: ' + p.stderr.toString().trim());
  fs.renameSync(tmp, video);
}

export function frameKeys(c: Compiled, frames: number[], o: { theme?: Theme; scale: number; quality: number; dir?: string }): string[] {
  const fps = c.meta.fps;
  const global = sha1({
    v: CACHE_VERSION,
    code: stageCodeHash(),
    meta: { w: c.meta.width, h: c.meta.height, fps, bg: c.meta.background },
    tokens: c.tokens,
    theme: o.theme || c.meta.theme,
    scale: o.scale,
    quality: o.quality,
  });
  const sceneHashes = new Map(c.scenes.map((s) => [s.id, sha1([sceneKey(s), footageStamp(o.dir, s)])]));
  return frames.map((n) =>
    sha1([
      global,
      MG.scenesAt(c, n / fps).map((x) => [sceneHashes.get(x.scene.id), x.scene.index, Math.round(x.lt * fps), x.pin, x.inType, x.pout, x.outType]),
    ]),
  );
}

export class Renderer extends EventEmitter<{ job: [Job] }> {
  project: Project;
  baseUrl: string | null;
  jobs = new Map<string, Job & { fiber: Fiber.Fiber<unknown, unknown> }>();
  private seq = 0;
  private starting: Promise<Browser> | null = null;
  private launched: Browser | null = null;
  private server: Server | null = null;

  constructor(project: Project, { baseUrl }: { baseUrl?: string } = {}) {
    super();
    this.project = project;
    this.baseUrl = baseUrl || null;
  }
  // one launch even when parallel workers ask at once (a second launch would leak a Chromium)
  browser(): Promise<Browser> {
    this.starting ??= (async () => {
      const { chromium } = await import('playwright');
      this.launched = await chromium.launch();
      if (!this.baseUrl) {
        this.server = await listen(createStageHandler(this.project));
        const addr = this.server.address();
        this.baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
      }
      return this.launched;
    })();
    return this.starting;
  }
  cacheDir(): string {
    return path.join(this.project.dir, 'out', 'cache', 'frames');
  }

  async page(target: Target, theme?: Theme, { scale = 1 }: { scale?: number } = {}): Promise<StagePage> {
    const b = await this.browser();
    const c = this.project.compiled(target);
    const p = (await b.newPage({ viewport: { width: c.meta.width, height: c.meta.height }, deviceScaleFactor: scale })) as StagePage;
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.message));
    const q = new URLSearchParams(target.asset !== undefined ? { asset: target.asset } : { composition: target.composition });
    if (theme) q.set('theme', theme);
    if (target.lang) q.set('lang', target.lang);
    await p.goto(`${this.baseUrl}/runtime/stage.html?${q}`);
    await p.evaluate(() => window.ready);
    return p;
  }

  // ---------------------------------------------------------------- resources (Effect)
  // A stage page, closed when the scope ends. scale < 1 renders the same layout at fewer pixels.
  pageR(target: Target, theme?: Theme, scale = 1): Effect.Effect<StagePage, RenderError, Scope.Scope> {
    return Effect.acquireRelease(
      attempt('open stage page', () => this.page(target, theme, { scale })),
      (p) => Effect.promise(() => p.close().catch(() => {})),
    );
  }
  // An ffmpeg encoder fed JPEG frames on stdin; killed if the scope ends before it finishes.
  encoderR(out: string, fps: number, fast: boolean): Effect.Effect<Encoder, never, Scope.Scope> {
    const enc = fast ? ['-preset', 'ultrafast', '-crf', '26'] : ['-preset', 'medium', '-crf', '18'];
    return Effect.acquireRelease(
      Effect.sync(() => {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const ff = spawn('ffmpeg', [
          '-y',
          '-v',
          'error',
          '-f',
          'image2pipe',
          '-framerate',
          String(fps),
          '-c:v',
          'mjpeg',
          '-i',
          '-',
          '-c:v',
          'libx264',
          ...enc,
          '-pix_fmt',
          'yuv420p',
          out,
        ]) as Encoder;
        let stderr = '';
        ff.stderr.on('data', (d) => (stderr += d));
        ff.finished = new Promise((r) => ff.on('close', (code) => r({ code, stderr })));
        return ff;
      }),
      (ff) => Effect.sync(() => void (ff.exitCode === null && ff.kill('SIGKILL'))),
    );
  }

  // ---------------------------------------------------------------- programs (Effect)
  // Render frames [range) into the frame cache, on up to `workers` pages in parallel.
  renderToCache(
    target: Target,
    o: { range: Range; theme?: Theme; scale: number; quality: number; workers: number; onFrame?: Progress },
  ): Effect.Effect<{ files: string[]; rendered: number; cached: number }, RenderError> {
    return Effect.gen({ self: this }, function* () {
      const c = this.project.compiled(target);
      const frames = Array.from({ length: o.range.toFrame - o.range.fromFrame }, (_, k) => o.range.fromFrame + k);
      const keys = frameKeys(c, frames, { ...o, dir: this.project.dir });
      const dir = this.cacheDir();
      fs.mkdirSync(dir, { recursive: true });
      const file = (k: string) => path.join(dir, k + '.jpg');
      const missing = frames.map((n, k) => ({ n, key: keys[k] })).filter((x) => !fs.existsSync(file(x.key)));
      // the same picture can appear at many frames (a hold); render each key once
      const todo = [...new Map(missing.map((x) => [x.key, x])).values()];
      let done = frames.length - missing.length;
      o.onFrame?.(done, frames.length);
      const n = Math.max(1, Math.min(o.workers, Math.ceil(todo.length / 10)));
      const per = Math.ceil(todo.length / n);
      const chunks = Array.from({ length: n }, (_, w) => todo.slice(w * per, (w + 1) * per)).filter((x) => x.length);
      const renderChunk = (chunk: typeof todo) =>
        Effect.scoped(
          Effect.gen({ self: this }, function* () {
            const p = yield* this.pageR(target, o.theme, o.scale);
            for (const { n: f, key } of chunk) {
              if (fs.existsSync(file(key))) continue; // a retry resumes where it stopped
              yield* attempt(`frame ${f}`, async () => {
                await p.evaluate((x) => window.renderFrameIndex(x), f);
                const buf = await p.screenshot({ type: 'jpeg', quality: o.quality });
                const tmp = `${file(key)}.${process.pid}.tmp`;
                fs.writeFileSync(tmp, buf);
                fs.renameSync(tmp, file(key));
              });
              done++;
              o.onFrame?.(Math.min(done, frames.length), frames.length);
            }
          }),
        ).pipe(Effect.retry(Schedule.recurs(1))); // a crashed page gets one fresh page
      yield* Effect.forEach(chunks, renderChunk, { concurrency: n, discard: true });
      o.onFrame?.(frames.length, frames.length);
      return { files: keys.map(file), rendered: todo.length, cached: frames.length - missing.length };
    });
  }

  // Frames [range) → MP4, through the frame cache.
  /** Several videos one after another (every language of a composition, say); progress counts frames across all of them. */
  videosE(items: { target: Target; options: VideoOptions }[], onFrame?: Progress): Effect.Effect<VideoResult[], RenderError> {
    const sizes = items.map(({ target, options }) => {
      const r = options.range ?? MG.frameRange(this.project.compiled(target));
      return r.toFrame - r.fromFrame;
    });
    const total = sizes.reduce((a, b) => a + b, 0);
    return Effect.forEach(
      items,
      ({ target, options }, k) => {
        const base = sizes.slice(0, k).reduce((a, b) => a + b, 0);
        return this.videoE(target, { ...options, onFrame: onFrame && ((done) => onFrame(base + done, total)) });
      },
      { concurrency: 1 },
    );
  }

  videoE(target: Target, o: VideoOptions): Effect.Effect<VideoResult, RenderError> {
    return Effect.gen({ self: this }, function* () {
      const c = this.project.compiled(target);
      const range = o.range ?? MG.frameRange(c);
      const fast = !!o.fast;
      const t0 = Date.now();
      const r = yield* this.renderToCache(target, {
        range,
        theme: o.theme,
        scale: o.scale ?? 1,
        quality: fast ? 80 : 95,
        workers: o.workers ?? 3,
        onFrame: o.onFrame,
      });
      const encoded = yield* Effect.scoped(
        Effect.gen({ self: this }, function* () {
          const ff = yield* this.encoderR(o.out, c.meta.fps, fast);
          yield* attempt('encode', async () => {
            for (const f of r.files) if (!ff.stdin.write(fs.readFileSync(f))) await new Promise((res) => ff.stdin.once('drain', res));
            ff.stdin.end();
          });
          return yield* Effect.promise(() => ff.finished);
        }),
      );
      if (encoded.code) return yield* new RenderError({ message: 'ffmpeg: ' + encoded.stderr.trim() });
      if (c.meta.sounds?.length)
        yield* attempt('sound', async () =>
          mixSounds(this.project.dir, o.out, c.meta.sounds!, range.fromFrame / c.meta.fps, (range.toFrame - range.fromFrame) / c.meta.fps),
        );
      return {
        out: o.out,
        fromFrame: range.fromFrame,
        toFrame: range.toFrame,
        frames: range.toFrame - range.fromFrame,
        rendered: r.rendered,
        cached: r.cached,
        seconds: +((Date.now() - t0) / 1000).toFixed(1),
      };
    });
  }

  // PNG per frame number. Not cached: goldens and checks want a fresh paint. Named by frame.
  stillsE(target: Target, frames: number[], o: { theme?: Theme; outDir: string; scale?: number }): Effect.Effect<Still[], RenderError> {
    return Effect.scoped(
      Effect.gen({ self: this }, function* () {
        fs.mkdirSync(o.outDir, { recursive: true });
        const fps = this.project.compiled(target).meta.fps;
        const p = yield* this.pageR(target, o.theme, o.scale ?? 1);
        const files: Still[] = [];
        for (const f of frames) {
          const file = path.join(o.outDir, `f${String(f).padStart(5, '0')}${o.theme ? '-' + o.theme : ''}.png`);
          yield* attempt(`still ${f}`, async () => {
            await p.evaluate((n) => window.renderFrameIndex(n), f);
            await p.screenshot({ path: file });
          });
          files.push({ frame: f, t: f / fps, file });
        }
        return files;
      }),
    );
  }

  // A quick look at a range: a small fast-encoded MP4 plus a strip of frames, side by side in outDir.
  previewE(
    target: Target,
    o: { range: Range; theme?: Theme; scale: number; strip: number; video: boolean; outDir: string; name: string; onFrame?: Progress },
  ): Effect.Effect<PreviewResult, RenderError> {
    return Effect.gen({ self: this }, function* () {
      const t0 = Date.now();
      const out: PreviewResult = { fromFrame: o.range.fromFrame, toFrame: o.range.toFrame, frames: o.range.frames, seconds: 0 };
      if (o.video) {
        const v = yield* this.videoE(target, {
          out: path.join(o.outDir, o.name + '.mp4'),
          workers: 3,
          theme: o.theme,
          range: o.range,
          scale: o.scale,
          fast: true,
          onFrame: o.onFrame,
        });
        Object.assign(out, { video: v.out, rendered: v.rendered, cached: v.cached });
      }
      if (o.strip) {
        const n = Math.min(o.strip, o.range.frames);
        const frames = [...new Set(Array.from({ length: n }, (_, k) => o.range.fromFrame + Math.round(((o.range.frames - 1) * k) / Math.max(1, n - 1))))];
        const files = yield* this.stillsE(target, frames, { theme: o.theme, outDir: path.join(o.outDir, 'tmp', o.name), scale: Math.min(o.scale, 0.25) });
        out.strip = yield* Effect.try({
          try: () => contactSheet(files, path.join(o.outDir, o.name + '-strip.png'), Math.min(n, 6)),
          catch: (e) => new RenderError({ message: String(e) }),
        });
      }
      out.seconds = +((Date.now() - t0) / 1000).toFixed(1);
      return out;
    });
  }

  // ---------------------------------------------------------------- promise API (used by operations)
  async run<A>(effect: Effect.Effect<A, RenderError>): Promise<A> {
    const exit = await Effect.runPromiseExit(effect);
    if (Exit.isSuccess(exit)) return exit.value;
    const e = Cause.squash(exit.cause);
    throw e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e));
  }
  video(target: Target, o: VideoOptions): Promise<VideoResult> {
    return this.run(this.videoE(target, o));
  }
  stills(target: Target, frames: number[], o: { theme?: Theme; outDir: string; scale?: number }): Promise<Still[]> {
    return this.run(this.stillsE(target, frames, o));
  }

  // ---------------------------------------------------------------- a website as a reference
  // Opens a page in light and dark, saves its first screen (and the whole page in light) and reads the design values it
  // really uses: colours by how much of the screen they cover, CSS custom properties on :root, fonts, corner radii, and
  // the words of its headings and buttons. What a promo in that site's style is built from.
  siteE(url: string, outDir: string): Effect.Effect<SiteCapture, RenderError> {
    return Effect.scoped(
      Effect.gen({ self: this }, function* () {
        fs.mkdirSync(outDir, { recursive: true });
        const b = yield* attempt('start browser', () => this.browser());
        let style: SiteStyle | null = null;
        let title = '';
        let full = { w: 0, h: 0 };
        const shots: Record<string, string> = {};
        const sections: SiteSection[] = [];
        for (const theme of ['light', 'dark'] as const) {
          const ctx = yield* Effect.acquireRelease(
            attempt('open browser context', () => b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })),
            (c) => Effect.promise(() => c.close().catch(() => {})),
          );
          const p = yield* attempt('open page', () => ctx.newPage());
          yield* attempt(`load ${url}`, () => p.goto(url, { waitUntil: 'networkidle', timeout: 45_000 }).then(() => p.waitForTimeout(800)));
          yield* attempt('hide consent banners', () => p.evaluate(hideConsent));
          shots[theme] = path.join(outDir, `${theme}.png`);
          yield* attempt('screenshot', () => p.screenshot({ path: shots[theme] }));
          if (theme === 'light') {
            shots.full = path.join(outDir, 'full.png');
            yield* attempt('full page', () => p.screenshot({ path: shots.full, fullPage: true }));
            title = yield* attempt('title', () => p.title());
            style = (yield* attempt('read style', () => p.evaluate(readSiteStyle))) as SiteStyle;
            full = (yield* attempt('page size', () => p.evaluate(() => ({ w: innerWidth, h: document.documentElement.scrollHeight })))) as {
              w: number;
              h: number;
            };
            const parts = yield* attempt('find sections', () => p.evaluate(findSections));
            for (const [i, { x, y, w, h, heading, text }] of parts.entries()) {
              const shot = path.join(outDir, `section-${i + 1}.png`);
              yield* attempt('section', () => p.screenshot({ path: shot, fullPage: true, clip: { x, y, width: w, height: h } }));
              sections.push({ shot, heading, text, y, w, h });
            }
          } else style!.darkVars = ((yield* attempt('read dark style', () => p.evaluate(readSiteStyle))) as SiteStyle).vars;
        }
        return { url, title, shots, style: style!, sections, full };
      }),
    );
  }
  site(url: string, outDir: string): Promise<SiteCapture> {
    return this.run(this.siteE(url, outDir));
  }

  // ---------------------------------------------------------------- background jobs
  // For long-lived servers (MCP, HTTP). cancel() interrupts the job; its scopes close every page and kill
  // every encoder it opened. Progress is emitted as 'job' events (the HTTP server streams them).
  start<A>(kind: string, input: unknown, make: (progress: Progress) => Effect.Effect<A, RenderError>): Job {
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
      if (Exit.isSuccess(exit)) Object.assign(job, { status: 'done', result: exit.value });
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

  async close(): Promise<void> {
    for (const job of this.jobs.values()) if (job.status === 'running') await Effect.runPromise(Fiber.interrupt(job.fiber));
    if (this.launched) await this.launched.close();
    if (this.server) {
      this.server.closeAllConnections(); // keep-alive sockets would hold the process open
      this.server.close();
    }
    this.launched = null;
    this.starting = null;
    this.server = null;
  }
}

// Contact sheet: label each still with its time and frame, and tile them (ffmpeg xstack).
export function contactSheet(files: Still[], out: string, cols = 4): string {
  const rows = Math.ceil(files.length / cols),
    cells = rows * cols,
    pad = cells - files.length;
  const inputs = files.flatMap((f) => ['-i', f.file]);
  // an ffmpeg built without freetype has no drawtext: the sheet is then made without the labels
  const lbl = (labels: boolean) =>
    files.map(
      (f, i) =>
        `[${i}:v]scale=480:-1${labels ? `,drawtext=text='${f.t.toFixed(2)}s  f${f.frame}':x=10:y=10:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6` : ''}[v${i}]`,
    );
  const fill = Array.from({ length: pad }, (_, i) => `color=c=gray:s=480x270:d=1[p${i}]`);
  const all = files.map((_, i) => `[v${i}]`).join('') + Array.from({ length: pad }, (_, i) => `[p${i}]`).join('');
  const layout = Array.from({ length: cells }, (_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 270}`).join('|');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tile = (labels: boolean) =>
    spawnSync('ffmpeg', [
      '-y',
      '-v',
      'error',
      ...inputs,
      '-filter_complex',
      [...lbl(labels), ...fill, `${all}xstack=inputs=${cells}:layout=${layout}:fill=gray`].join(';'),
      '-frames:v',
      '1',
      out,
    ]);
  let r = tile(true);
  if (r.status && r.stderr.toString().includes('drawtext')) r = tile(false);
  if (r.status) throw new Error(r.stderr.toString());
  return out;
}

// Runs in the page: the design values it uses, weighted by how much of the first screens they cover.
// Runs in the page: the page's parts, top to bottom (the hero, each band of features, the pricing, the footer), as
// boxes in page pixels with their heading and first words, for a promo to show one at a time. A part is a wide block
// between 240 and 1600 px tall that holds no other part; at most 10.
function findSections(): { x: number; y: number; w: number; h: number; heading: string; text: string }[] {
  const wide = (r: DOMRect) => r.width >= innerWidth * 0.6 && r.height >= 240 && r.height <= 1600;
  const all = Array.from(document.querySelectorAll<HTMLElement>('body *')).filter((e) => {
    const cs = getComputedStyle(e);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.position !== 'fixed' && wide(e.getBoundingClientRect());
  });
  // the outermost wide blocks whose own children are not all wide blocks too
  const parts = all.filter((e) => !all.some((o) => o !== e && o.contains(e)));
  const split = (e: HTMLElement): HTMLElement[] => {
    const kids = Array.from(e.children).filter((k) => all.includes(k as HTMLElement)) as HTMLElement[];
    return kids.length >= 2 ? kids.flatMap(split) : [e];
  };
  const out = parts
    .flatMap((e) => (e.getBoundingClientRect().height > innerHeight * 1.5 ? split(e) : [e]))
    .map((e) => {
      const r = e.getBoundingClientRect();
      const h = e.querySelector('h1, h2, h3');
      return {
        x: Math.max(0, Math.round(r.left + scrollX)),
        y: Math.max(0, Math.round(r.top + scrollY)),
        w: Math.round(Math.min(r.width, innerWidth)),
        h: Math.round(r.height),
        heading: (h?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
        text: (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 280),
      };
    })
    .filter((p) => p.text)
    .sort((a, b) => a.y - b.y);
  return out.filter((p, i) => !out.slice(0, i).some((q) => p.y < q.y + q.h - 40)).slice(0, 10);
}

// Runs in the page: hides cookie and consent prompts (a box laid over the page that asks about cookies, tracking or
// privacy and has a button to answer) so the pictures show the site, not the prompt.
function hideConsent(): void {
  const asks = /cookie|consent|gdpr|privacy|tracking|analytics|隐私|统计|追踪/i;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
    const pos = getComputedStyle(el).position;
    if (pos === 'static' || pos === 'relative' || el.matches('header, nav') || el.querySelector('nav')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.width * r.height > innerWidth * innerHeight * 0.5) continue;
    if (asks.test(el.innerText || '') && el.querySelector('button, [role=button], a[class*=btn i], a[class*=button i]'))
      el.style.setProperty('display', 'none', 'important');
  }
}

function readSiteStyle(): SiteStyle {
  const area = new Map<string, { share: number; as: 'background' | 'text' | 'border' }>();
  const fonts = new Map<string, number>();
  const radii = new Map<string, number>();
  const screen = innerWidth * innerHeight * 3;
  const add = (c: string, w: number, as: 'background' | 'text' | 'border') => {
    if (!c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c)) return;
    const k = `${as} ${c}`;
    area.set(k, { share: (area.get(k)?.share ?? 0) + w, as });
  };
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('body, body *'))) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.top > innerHeight * 3) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const a = Math.min(r.width * r.height, screen) / screen;
    add(cs.backgroundColor, a, 'background');
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (own) {
      const w = (el.textContent || '').trim().length;
      add(cs.color, w / 1000, 'text');
      const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      fonts.set(f, (fonts.get(f) ?? 0) + w);
    }
    if (parseFloat(cs.borderTopWidth) > 0) add(cs.borderTopColor, a / 10, 'border');
    if (cs.borderRadius && cs.borderRadius !== '0px') radii.set(cs.borderRadius, (radii.get(cs.borderRadius) ?? 0) + 1);
  }
  // the custom properties set on the root (in media queries and theme selectors too), as the page computes them now;
  // long values (inline SVG, gradients of gradients) are left out
  const names = new Set<string>();
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && /(^|[\s,(])(:root|html|body)\b/.test(rule.selectorText))
        for (const name of Array.from(rule.style)) if (name.startsWith('--')) names.add(name);
      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets))
    try {
      walk(sheet.cssRules);
    } catch {
      // another origin's sheet
    }
  const vars: Record<string, string> = {};
  const root = getComputedStyle(document.documentElement);
  for (const name of names) {
    const v = root.getPropertyValue(name).trim();
    if (v && v.length <= 120 && !v.includes('url(') && Object.keys(vars).length < 120) vars[name] = v;
  }
  const fontTotal = [...fonts.values()].reduce((a, b) => a + b, 0) || 1;
  const words = (sel: string, n: number) =>
    [
      ...new Set(
        Array.from(document.querySelectorAll<HTMLElement>(sel))
          .map((e) => (e.innerText || '').trim().replace(/\s+/g, ' '))
          .filter((t) => t && t.length < 120),
      ),
    ].slice(0, n);
  return {
    description: document.querySelector<HTMLMetaElement>('meta[name=description]')?.content ?? '',
    colors: [...area.entries()]
      .map(([k, v]) => ({ color: k.slice(k.indexOf(' ') + 1), share: +v.share.toFixed(3), as: v.as }))
      .sort((a, b) => b.share - a.share)
      .slice(0, 16),
    vars,
    fonts: [...fonts.entries()]
      .map(([family, n]) => ({ family, share: +(n / fontTotal).toFixed(2) }))
      .sort((a, b) => b.share - a.share)
      .slice(0, 5),
    radii: [...radii.entries()]
      .map(([radius, count]) => ({ radius, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    headings: words('h1, h2, h3', 12),
    buttons: words('button, a[class*=button i], a[class*=btn i], [role=button]', 12),
  };
}
