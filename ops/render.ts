// Headless render pipeline (DP4). No display, no GPU.
//
// Effect is used here, and only here (the design lint enforces it): this is where processes, pages, temp
// files, parallel workers and cancellation live. Every resource a job opens (a stage page, an ffmpeg process)
// is acquired in the job's scope and released when the job ends, fails or is cancelled.
//
// Pipeline for a video:  range → frame keys → cache lookup → render missing frames on N grabbers → encode.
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
import type { SiteCapture, SitePart, SiteSection, SiteStyle } from './sites.ts';
import { findSections, freezeParts, hideConsent, readSheets, readSiteStyle, type FrozenPart } from './site-style.ts';
import { openGrabber } from './frame-grab.ts';
import * as diag from '../runtime/diag.ts';
import type { Compiled, CompiledGroup, Doc, Range, Sound, TokenTree } from '../core/types.ts';
import { ffmpeg } from './ffmpeg.ts';
import { checkGrading, launchChromium } from './chromium.ts';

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
/** How a video is encoded, beyond final or draft: the codec, quality (CRF) or a target bitrate, the encoder's speed, the
 * keyframe interval and the sound's bitrate. Each one left out takes final's (or draft's) value. */
export type Encode = {
  codec?: 'h264' | 'h265';
  /** Constant quality, 0 (lossless) to 51; lower is better and larger. */
  crf?: number;
  /** A target bitrate in kbps instead of a constant quality. */
  bitrate?: number;
  preset?: (typeof PRESETS)[number];
  /** Seconds between keyframes. */
  keyframe?: number;
  /** The sound's bitrate in kbps. */
  audio?: number;
};
export const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'] as const;
/** What final and draft are, so the Studio can show them and a person start from one. */
export const ENCODE_DEFAULTS = {
  final: { codec: 'h264', crf: 18, preset: 'veryfast', keyframe: 2, audio: 192 },
  draft: { codec: 'h264', crf: 26, preset: 'ultrafast', keyframe: 2, audio: 128 },
} as const;
/** ffmpeg's video arguments for an encode. */
export function encodeArgs(fps: number, fast: boolean, e: Encode = {}): string[] {
  const d = ENCODE_DEFAULTS[fast ? 'draft' : 'final'];
  const h265 = (e.codec ?? d.codec) === 'h265';
  const rate = e.bitrate
    ? ['-b:v', `${Math.round(e.bitrate)}k`, '-maxrate', `${Math.round(e.bitrate * 1.5)}k`, '-bufsize', `${Math.round(e.bitrate * 2)}k`]
    : ['-crf', String(e.crf ?? d.crf)];
  return [
    '-c:v',
    h265 ? 'libx265' : 'libx264',
    '-preset',
    e.preset ?? d.preset,
    ...rate,
    '-g',
    String(Math.max(1, Math.round(fps * (e.keyframe ?? d.keyframe)))),
    ...(h265 ? ['-tag:v', 'hvc1', '-x265-params', 'log-level=error'] : []),
  ];
}
export type VideoOptions = { out: string; workers?: number; theme?: Theme; range?: Range; scale?: number; fast?: boolean; encode?: Encode; onFrame?: Progress };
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

const CACHE_VERSION = 2;
const STAGE_FILES = ['stage.html', 'runtime.ts', 'protocol.ts', 'adjust.ts', 'm3e.css', '../core/core.ts', '../core/grade.ts'].map((f) => `runtime/${f}`);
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
// what a group paints, whatever time it is placed at: its elements with their windows counted from its start
const sceneKey = (s: CompiledGroup) => {
  const { start: _a, end: _b, startFrame: _c, endFrame: _d, index: _e, children: _f, layers, ...paint } = s;
  return {
    ...paint,
    layers: layers.map(({ start: _s, end: _n, startFrame, endFrame, ...l }) => ({ ...l, from: startFrame - s.startFrame, to: endFrame - s.startFrame })),
  };
};

// A video layer's frames come from its clip, so a frame's key also names the clip's size and age (a clip replaced
// under the same name renders again).
const footageStamp = (dir: string | undefined, s: CompiledGroup) =>
  s.layers
    .filter((l) => l.type === 'video')
    .map((l) => {
      const src = String(l.props.src ?? '');
      // a linked video by its absolute path, else a path in the project
      const f = dir && (path.isAbsolute(src) && fs.existsSync(src) ? src : path.resolve(dir, src.replace(/^\//, '')));
      const st = f && fs.existsSync(f) ? fs.statSync(f) : null;
      return st ? `${st.size}-${Math.round(st.mtimeMs)}` : '';
    });

/** A keyframed volume (gain points, seconds from the sound's start) as an ffmpeg expression of t, the time since
 * the trimmed sound begins (off seconds into it): straight lines between the points, flat before and after. */
export function gainExpr(g: [number, number][], off = 0): string {
  const p = g.map(([t, v]) => [+(t - off).toFixed(4), v] as const);
  const terms = [`lt(t,${p[0]![0]})*${p[0]![1]}`, `gte(t,${p.at(-1)![0]})*${p.at(-1)![1]}`];
  for (let k = 1; k < p.length; k++) {
    const [a, va] = p[k - 1]!,
      [b, vb] = p[k]!;
    if (b <= a) continue;
    terms.push(`gte(t,${a})*lt(t,${b})*(${va}+${+(vb - va).toFixed(5)}*(t-${a})/${+(b - a).toFixed(4)})`);
  }
  return terms.join('+');
}

// The composition's sounds, mixed under a rendered stretch [from, from + len) seconds of the video, as AAC.
function mixSounds(dir: string, video: string, sounds: Sound[], from: number, len: number, kbps = 192) {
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
    f2.push(
      s.gain ? `volume='${gainExpr(s.gain, Math.max(0, -at))}':eval=frame` : `volume=${s.volume ?? 1}`,
      `adelay=${Math.round(Math.max(0, at) * 1000)}:all=1`,
    );
    chains.push(`[${k + 1}:a]${f2.join(',')}[a${i}]`);
  });
  if (!chains.length) return;
  const labels = chains.map((c) => c.slice(c.lastIndexOf('[')));
  const graph = [...chains, `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,apad,atrim=duration=${len.toFixed(3)}[mix]`].join(
    ';',
  );
  const tmp = video.replace(/\.mp4$/, '') + '.sound.mp4';
  const p = spawnSync(ffmpeg(), [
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
    `${kbps}k`,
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
    // what nested compositions paint (their documents and clips); which of their frames shows follows the outer time
    nested: Object.entries(c.nested || {}).map(([name, n]) => [name, n.meta, n.groups.map((s) => [sceneKey(s), footageStamp(o.dir, s)])]),
    tokens: c.tokens,
    theme: o.theme || c.meta.theme,
    scale: o.scale,
    quality: o.quality,
  });
  const sceneHashes = new Map(c.groups.map((s) => [s.id, sha1([sceneKey(s), footageStamp(o.dir, s)])]));
  return frames.map((n) =>
    sha1([
      global,
      MG.groupsAt(c, n / fps).map((x) => [sceneHashes.get(x.group.id), x.group.index, Math.round(x.lt * fps), x.pin, x.inType, x.pout, x.outType]),
    ]),
  );
}

/** How many stage pages stay open between calls, and for how long (each holds a page's memory in Chromium). */
const WARM_PAGES = 2;
const WARM_MS = 60_000;
/** Whether a composition (or one it nests) has a code layer. */
const hasCode = (c: Compiled): boolean => [c, ...Object.values(c.nested ?? {})].some((x) => x.groups.some((g) => g.layers.some((l) => l.type === 'code')));
/** The media folder as it is now (names, sizes, times): a picture or clip changed there is reloaded. */
function mediaStamp(dir: string): string {
  const out: string[] = [];
  const walk = (d: string) => {
    const s = fs.statSync(d, { bigint: true, throwIfNoEntry: false });
    out.push(`${d}=${s ? `${s.size}:${s.mtimeNs}` : '-'}`);
    if (!s?.isDirectory()) return;
    for (const n of fs.readdirSync(d)) walk(path.join(d, n));
  };
  walk(path.join(dir, 'media'));
  return out.join('\n');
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
      await this.stage();
      const b = await launchChromium();
      // a Chromium that crashed or was closed is launched again on the next ask, instead of failing every page after
      b.on('disconnected', () => {
        if (this.launched === b) {
          this.launched = null;
          this.starting = null;
          for (const w of this.warm.values()) clearTimeout(w.timer);
          this.warm.clear(); // its kept pages went with it
        }
      });
      this.launched = b;
      return b;
    })();
    this.starting.catch(() => (this.starting = null));
    return this.starting;
  }
  // the stage server the pages load from (a renderer given a base URL uses that one)
  private serving: Promise<string> | null = null;
  stage(): Promise<string> {
    this.serving ??= (async () => {
      if (!this.baseUrl) {
        this.server = await listen(createStageHandler(this.project));
        const addr = this.server.address();
        this.baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
      }
      return this.baseUrl;
    })();
    return this.serving;
  }
  cacheDir(): string {
    return path.join(this.project.dir, 'out', 'cache', 'frames');
  }

  // Stage pages kept open after use (WARM_PAGES at most, each for WARM_MS): the next still, layers_at or lint of the
  // same target, look and version paints on a page that has it loaded instead of loading it again. A page is reused
  // only while the compiled composition it was opened for is the one kept now (none of its files changed), the media
  // folder is as it was, and it reported no script error.
  private warm = new Map<string, { page: StagePage; timer: ReturnType<typeof setTimeout> }>();
  private shown = new WeakMap<Page, { key: string; compiled: Compiled; media: string }>();

  async page(target: Target, theme?: Theme, { scale = 1 }: { scale?: number } = {}): Promise<StagePage> {
    const c = this.project.compiled(target);
    const key = JSON.stringify([target.asset ?? null, target.composition ?? null, target.lang ?? null, theme ?? null, scale]);
    const media = mediaStamp(this.project.dir);
    const kept = this.warm.get(key);
    if (kept) {
      this.warm.delete(key);
      clearTimeout(kept.timer);
      const was = this.shown.get(kept.page);
      const ok = was?.media === media && !kept.page.errors.length && !kept.page.isClosed();
      if (ok && was.compiled === c) return kept.page;
      // changed since: the page loads the new version itself, as the preview does after every edit
      if (ok && (await this.reload(kept.page, target, theme, c))) {
        this.shown.set(kept.page, { key, compiled: c, media });
        return kept.page;
      }
      await kept.page.close().catch(() => {});
    }
    const open = async () =>
      checkGrading(await this.browser(), c).newPage({ viewport: { width: c.meta.width, height: c.meta.height }, deviceScaleFactor: scale });
    const p = (await open().catch(async (e: Error) => {
      if (!/has been closed|disconnected/i.test(e.message)) throw e;
      // the browser went away between asks: start a new one, once
      this.launched = null;
      this.starting = null;
      return open();
    })) as StagePage;
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.message));
    const q = new URLSearchParams(target.asset !== undefined ? { asset: target.asset } : { composition: target.composition });
    if (theme) q.set('theme', theme);
    if (target.lang) q.set('lang', target.lang);
    await p.goto(`${this.baseUrl}/runtime/stage.html?${q}`);
    await p.evaluate(() => window.ready);
    // a pin (an export's frozen version) is never asked for again, and a code layer's page keeps a clock of its own
    // that a later call must not find run on: their pages close after use
    if (!this.project.isPinned(target.composition) && !hasCode(c)) this.shown.set(p, { key, compiled: c, media });
    return p;
  }
  // Loads the target as it is now into a stage page that showed an earlier version of it; false when it could not.
  private async reload(p: StagePage, target: Target, theme: Theme | undefined, c: Compiled): Promise<boolean> {
    try {
      const v = p.viewportSize();
      if (v?.width !== c.meta.width || v?.height !== c.meta.height) await p.setViewportSize({ width: c.meta.width, height: c.meta.height });
      const q = new URLSearchParams(target.asset !== undefined ? { asset: target.asset } : { composition: target.composition });
      if (target.lang) q.set('lang', target.lang);
      await p.evaluate(
        async ({ q, theme }) => {
          const { doc, tokens } = await fetch('../api/stage?' + q).then((r) => r.json());
          if (theme) doc.meta = { ...doc.meta, theme };
          await window.MOGA.load(doc, tokens);
        },
        { q: q.toString(), theme: theme ?? null },
      );
      return !p.errors.length;
    } catch {
      return false;
    }
  }
  /** Closes the pages kept for the next call. */
  async dropKept(): Promise<void> {
    const kept = [...this.warm.values()];
    this.warm.clear();
    for (const w of kept) {
      clearTimeout(w.timer);
      await w.page.close().catch(() => {});
    }
  }
  /** How many stage pages are open, kept for the next call. */
  get keptPages(): number {
    return this.warm.size;
  }
  /** Done with a page from page(): kept warm for the next call on the same target, or closed. */
  async release(p: StagePage): Promise<void> {
    const was = this.shown.get(p);
    if (!was || p.errors.length || p.isClosed() || !this.launched) return p.close().catch(() => {});
    const old = this.warm.get(was.key);
    if (old) {
      clearTimeout(old.timer);
      await old.page.close().catch(() => {});
    }
    const timer = setTimeout(() => {
      if (this.warm.get(was.key)?.page !== p) return;
      this.warm.delete(was.key);
      void p.close().catch(() => {});
    }, WARM_MS);
    timer.unref();
    this.warm.delete(was.key);
    this.warm.set(was.key, { page: p, timer });
    // the oldest kept page goes first
    for (const [k, w] of this.warm) {
      if (this.warm.size <= WARM_PAGES) break;
      this.warm.delete(k);
      clearTimeout(w.timer);
      await w.page.close().catch(() => {});
    }
  }

  // ---------------------------------------------------------------- resources (Effect)
  // A stage page, closed when the scope ends. scale < 1 renders the same layout at fewer pixels.
  pageR(target: Target, theme?: Theme, scale = 1): Effect.Effect<StagePage, RenderError, Scope.Scope> {
    return Effect.acquireRelease(
      attempt('open stage page', () => this.page(target, theme, { scale })),
      (p) => Effect.promise(() => this.release(p)),
    );
  }
  // A frame grabber on the stage (ops/frame-grab.ts), closed when the scope ends; where one cannot be had, or for
  // fewer pixels than the composition's (a grabber's capture ignores the device scale), a stage page and its
  // screenshots (the same pixels, slower).
  grabberR(target: Target, theme: Theme | undefined, scale: number): Effect.Effect<(n: number, quality: number) => Promise<Buffer>, RenderError, Scope.Scope> {
    return Effect.gen({ self: this }, function* () {
      const grab = yield* Effect.acquireRelease(
        Effect.promise(async () => {
          const base = await this.stage();
          const c = this.project.compiled(target);
          const q = new URLSearchParams(target.asset !== undefined ? { asset: target.asset } : { composition: target.composition });
          if (theme) q.set('theme', theme);
          if (target.lang) q.set('lang', target.lang);
          return scale === 1 ? openGrabber(`${base}/runtime/stage.html?${q}`, c.meta.width, c.meta.height).catch(() => null) : null;
        }),
        (g) => Effect.promise(() => g?.close() ?? Promise.resolve()),
      );
      if (grab) return (n: number, quality: number) => grab.frame(n, quality);
      const p = yield* this.pageR(target, theme, scale);
      return async (n: number, quality: number) => {
        await p.evaluate((x) => window.renderFrameIndex(x), n);
        return p.screenshot({ type: 'jpeg', quality });
      };
    });
  }
  // An ffmpeg encoder fed JPEG frames on stdin; killed if the scope ends before it finishes.
  encoderR(out: string, fps: number, fast: boolean, e?: Encode): Effect.Effect<Encoder, never, Scope.Scope> {
    const enc = encodeArgs(fps, fast, e);
    return Effect.acquireRelease(
      Effect.sync(() => {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const ff = spawn(ffmpeg(), [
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
          ...enc,
          '-pix_fmt',
          'yuv420p',
          out,
        ]) as Encoder;
        let stderr = '';
        ff.stderr.on('data', (d) => (stderr += d));
        // a cancelled job kills ffmpeg while a frame is on its way: the broken pipe is the cancel, not a server crash
        ff.stdin.on('error', () => {});
        ff.finished = new Promise((r) => ff.on('close', (code) => r({ code, stderr })));
        return ff;
      }),
      // wait for the killed encoder to exit, so a cancel that returns has nothing left running
      (ff) =>
        Effect.promise(async () => {
          if (ff.exitCode === null && ff.signalCode === null) ff.kill('SIGKILL');
          await ff.finished;
        }),
    );
  }

  // ---------------------------------------------------------------- programs (Effect)
  // Render frames [range) into the frame cache, on up to `workers` pages in parallel.
  renderToCache(
    target: Target,
    o: {
      range: Range;
      theme?: Theme;
      scale: number;
      quality: number;
      workers: number;
      onFrame?: Progress;
      /** each frame's file as it is ready (k counts from the range's first frame), cached ones first */
      onFile?: (k: number, file: string) => void;
    },
  ): Effect.Effect<{ files: string[]; rendered: number; cached: number }, RenderError> {
    return Effect.gen({ self: this }, function* () {
      const c = this.project.compiled(target);
      const frames = Array.from({ length: o.range.toFrame - o.range.fromFrame }, (_, k) => o.range.fromFrame + k);
      const keys = frameKeys(c, frames, { ...o, dir: this.project.dir });
      const dir = this.cacheDir();
      fs.mkdirSync(dir, { recursive: true });
      const file = (k: string) => path.join(dir, k + '.jpg');
      const missing = frames.map((n, k) => ({ n, key: keys[k] })).filter((x) => !fs.existsSync(file(x.key)));
      // positions of each key in the range, so a picture is handed on for every frame that shows it
      const at = new Map<string, number[]>();
      keys.forEach((key, k) => (at.get(key) ?? at.set(key, []).get(key)!).push(k));
      const ready = (key: string) => at.get(key)!.forEach((k) => o.onFile?.(k, file(key)));
      for (const key of at.keys()) if (fs.existsSync(file(key))) ready(key);
      // the same picture can appear at many frames (a hold); render each key once
      const todo = [...new Map(missing.map((x) => [x.key, x])).values()];
      let done = frames.length - missing.length;
      o.onFrame?.(done, frames.length);
      const n = Math.max(1, Math.min(o.workers, Math.ceil(todo.length / 10)));
      // workers take the next frame in order, so frames are finished about in order and the encoder can follow them
      let next = 0;
      const renderWorker = () => {
        // the frame this worker was on when its page crashed is the first it does on a fresh page
        let mine = -1;
        return Effect.scoped(
          Effect.gen({ self: this }, function* () {
            const grab = yield* this.grabberR(target, o.theme, o.scale);
            for (let i = mine >= 0 ? mine : next++; i < todo.length; i = next++) {
              mine = i;
              const { n: f, key } = todo[i];
              if (fs.existsSync(file(key))) continue; // a retry resumes where it stopped
              yield* attempt(`frame ${f}`, async () => {
                const buf = await diag.span('render.capture', () => grab(f, o.quality));
                const tmp = `${file(key)}.${process.pid}.tmp`;
                fs.writeFileSync(tmp, buf);
                fs.renameSync(tmp, file(key));
              });
              mine = -1;
              ready(key);
              done++;
              o.onFrame?.(Math.min(done, frames.length), frames.length);
            }
            mine = -1;
          }),
        ).pipe(Effect.retry(Schedule.recurs(1))); // a crashed page gets one fresh page
      };
      yield* Effect.all(Array.from({ length: n }, renderWorker), { concurrency: n, discard: true });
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
      // a render wants the memory: the pages kept for the next still go first
      yield* Effect.promise(() => this.dropKept());
      const c = this.project.compiled(target);
      const range = o.range ?? MG.frameRange(c);
      const fast = !!o.fast;
      const t0 = Date.now();
      // the encoder takes the frames in order while later ones are still being painted
      const total = range.toFrame - range.fromFrame;
      const files: (string | undefined)[] = Array.from({ length: total });
      let wake: (() => void) | null = null;
      let failed = false;
      const { r, encoded } = yield* Effect.scoped(
        Effect.gen({ self: this }, function* () {
          const ff = yield* this.encoderR(o.out, c.meta.fps, fast, o.encode);
          const feed = (async () => {
            for (let k = 0; k < total; k++) {
              while (!files[k]) {
                if (failed) return;
                await new Promise<void>((res) => (wake = res));
              }
              if (!diag.span('render.write', () => ff.stdin.write(fs.readFileSync(files[k]!)))) await new Promise((res) => ff.stdin.once('drain', res));
            }
            ff.stdin.end();
          })();
          const r = yield* this.renderToCache(target, {
            range,
            theme: o.theme,
            scale: o.scale ?? 1,
            quality: fast ? 80 : 95,
            workers: o.workers ?? 3,
            onFrame: o.onFrame,
            onFile: (k, f) => {
              files[k] = f;
              wake?.();
            },
          }).pipe(
            Effect.tapError(() =>
              Effect.sync(() => {
                failed = true;
                wake?.();
              }),
            ),
          );
          yield* attempt('encode', () => diag.span('render.encode', () => feed));
          return { r, encoded: yield* Effect.promise(() => ff.finished) };
        }),
      );
      if (encoded.code) return yield* new RenderError({ message: 'ffmpeg: ' + encoded.stderr.trim() });
      if (c.meta.sounds?.length)
        yield* attempt('sound', async () =>
          mixSounds(
            this.project.dir,
            o.out,
            c.meta.sounds!,
            range.fromFrame / c.meta.fps,
            (range.toFrame - range.fromFrame) / c.meta.fps,
            o.encode?.audio ?? ENCODE_DEFAULTS[fast ? 'draft' : 'final'].audio,
          ),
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

  // Frames of a document made on the spot (a component previewed on its own), not one kept in the project: a blank
  // stage page loads it, and the page's script errors come back with the frames.
  docStillsE(doc: Doc, frames: number[], o: { theme?: Theme; outDir: string }): Effect.Effect<{ files: Still[]; errors: string[] }, RenderError> {
    return Effect.scoped(
      Effect.gen({ self: this }, function* () {
        fs.mkdirSync(o.outDir, { recursive: true });
        const c = MG.compile(doc, this.project.tokens());
        const base = yield* attempt('start stage server', () => this.stage());
        const b = yield* attempt('start browser', async () => checkGrading(await this.browser(), c));
        const p = yield* Effect.acquireRelease(
          attempt('open stage page', async () => {
            const page = (await b.newPage({ viewport: { width: c.meta.width, height: c.meta.height } })) as StagePage;
            page.errors = [];
            page.on('pageerror', (e) => page.errors.push(e.message));
            await page.goto(`${base}/runtime/stage.html`);
            await page.evaluate(() => window.ready);
            return page;
          }),
          (page) => Effect.promise(() => page.close().catch(() => {})),
        );
        const themed = { ...doc, meta: { ...doc.meta, ...(o.theme ? { theme: o.theme } : {}) } };
        yield* attempt('load document', () => p.evaluate(([d, t]) => window.MOGA.load(d as Doc, t as TokenTree), [themed, this.project.tokens()] as const));
        const files: Still[] = [];
        for (const f of frames) {
          const file = path.join(o.outDir, `f${String(f).padStart(5, '0')}.png`);
          yield* attempt(`still ${f}`, async () => {
            await p.evaluate((n) => window.renderFrameIndex(n), f);
            await p.screenshot({ path: file });
          });
          files.push({ frame: f, t: f / c.meta.fps, file });
        }
        // an error thrown from renderAt reaches the page a moment after the frame
        yield* attempt('settle', () => p.waitForTimeout(50));
        return { files, errors: [...p.errors] };
      }),
    );
  }
  docStills(doc: Doc, frames: number[], o: { theme?: Theme; outDir: string }): Promise<{ files: Still[]; errors: string[] }> {
    return this.run(this.docStillsE(doc, frames, o));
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
        let kept: { parts: SitePart[]; fonts?: string } = { parts: [] };
        for (const theme of ['light', 'dark'] as const) {
          const ctx = yield* Effect.acquireRelease(
            attempt('open browser context', () => b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })),
            (c) => Effect.promise(() => c.close().catch(() => {})),
          );
          const p = yield* attempt('open page', () => ctx.newPage());
          yield* attempt(`load ${url}`, () => p.goto(url, { waitUntil: 'networkidle', timeout: 45_000 }).then(() => p.waitForTimeout(800)));
          yield* attempt('hide consent banners', () => p.evaluate(hideConsent));
          // scroll through once, so lazy pictures load before anything is read or frozen
          if (theme === 'light')
            yield* attempt('scroll', () =>
              p.evaluate(async () => {
                for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) {
                  scrollTo(0, y);
                  await new Promise((r) => setTimeout(r, 120));
                }
                scrollTo(0, 0);
                await new Promise((r) => setTimeout(r, 300));
              }),
            );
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
            // the page itself, not pictures of it: its parts and their pieces as HTML with the styles written on,
            // their images and the site's own fonts kept beside them, so a promo rebuilds the real elements
            const frozen = yield* attempt('freeze parts', () => p.evaluate(freezeParts, parts));
            const sheets = yield* attempt('read sheets', () => p.evaluate(readSheets));
            kept = yield* attempt('keep parts', () =>
              keepParts(
                p,
                outDir,
                frozen,
                sheets,
                style!.fonts.map((f) => f.family),
              ),
            );
          } else style!.darkVars = ((yield* attempt('read dark style', () => p.evaluate(readSiteStyle))) as SiteStyle).vars;
        }
        return { url, title, shots, style: style!, sections, full, ...kept };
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
    for (const w of this.warm.values()) clearTimeout(w.timer);
    this.warm.clear();
    for (const job of this.jobs.values()) if (job.status === 'running') await Effect.runPromise(Fiber.interrupt(job.fiber));
    if (this.launched) await this.launched.close();
    if (this.server) {
      this.server.closeAllConnections(); // keep-alive sockets would hold the process open
      this.server.close();
      this.baseUrl = null; // ours: the next job starts a new one
    }
    this.launched = null;
    this.starting = null;
    this.server = null;
    this.serving = null;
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
    spawnSync(ffmpeg(), [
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

/** A PNG's width and height, from its header. */
function pngSize(file: string): { w: number; h: number } {
  const b = fs.readFileSync(file).subarray(16, 24);
  return { w: b.readUInt32BE(0), h: b.readUInt32BE(4) };
}
/** What `look` returns: frames tiled cols × rows into one JPEG whose longer side is maxEdge, each with a band under it
 * that names its time and frame (as a video call names each person under their picture: nothing drawn over the frame).
 * One frame alone is that frame, scaled, without a band (its time is in the answer). */
export function lookSheet(files: Still[], out: string, o: { cols: number; rows: number; maxEdge: number }): string {
  const one = files.length === 1;
  const cols = one ? 1 : o.cols,
    rows = one ? 1 : o.rows;
  const { w, h } = pngSize(files[0].file);
  const band = one ? 0 : 0.14;
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  // tiles a few pixels apart, so two frames of the same background do not run into one
  const gap = one ? 0 : 4;
  const cw = even((o.maxEdge - gap * Math.max(cols - 1, rows - 1)) / Math.max(cols, ((rows * h) / w) * (1 + band)));
  const ch = even((cw * h) / w);
  const bh = one ? 0 : even(Math.max(20, ch * band));
  const font = Math.round(bh * 0.55);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const cells = cols * rows;
  const inputs = files.flatMap((f) => ['-i', f.file]);
  const filter = (labels: boolean) => {
    const tiles = files.map((f, k) => {
      const caption = `${f.t.toFixed(2)}s  f${f.frame}`;
      return `[${k}:v]scale=${cw}:${ch}${bh ? `,pad=${cw}:${ch + bh}:0:0:color=0x1c1b1f` : ''}${
        bh && labels ? `,drawtext=text='${caption}':x=(w-text_w)/2:y=${ch}+(${bh}-text_h)/2:fontsize=${font}:fontcolor=0xe6e1e5` : ''
      }[v${k}]`;
    });
    if (one) return tiles[0].replace(/\[v0\]$/, '');
    const pad = Array.from({ length: cells - files.length }, (_, k) => `color=c=0x1c1b1f:s=${cw}x${ch + bh}:d=1[p${k}]`);
    const all = files.map((_, k) => `[v${k}]`).join('') + pad.map((_, k) => `[p${k}]`).join('');
    const layout = Array.from({ length: cells }, (_, k) => `${(k % cols) * (cw + gap)}_${Math.floor(k / cols) * (ch + bh + gap)}`).join('|');
    return [...tiles, ...pad, `${all}xstack=inputs=${cells}:layout=${layout}:fill=0x1c1b1f`].join(';');
  };
  const tile = (labels: boolean) =>
    spawnSync(ffmpeg(), ['-y', '-v', 'error', ...inputs, '-filter_complex', filter(labels), '-frames:v', '1', '-q:v', '4', out]);
  let r = tile(true);
  // an ffmpeg built without freetype has no drawtext: the grid is then made without the captions
  if (r.status && r.stderr.toString().includes('drawtext')) r = tile(false);
  if (r.status) throw new Error(r.stderr.toString());
  return out;
}

// Writes the frozen parts under <outDir>/html/ and brings what they point at home: every picture they load goes to
// <outDir>/assets/ and the @font-face files of the fonts the page uses to <outDir>/fonts/ (with fonts.css), each
// rewritten to its /sites/<name>/… address so the stage draws them without the network.
async function keepParts(
  p: Page,
  outDir: string,
  frozen: FrozenPart[],
  sheets: { href?: string; text?: string }[],
  families: string[],
): Promise<{ parts: SitePart[]; fonts?: string }> {
  const at = `/sites/${path.basename(outDir)}/`;
  for (const d of ['html', 'assets', 'fonts']) fs.mkdirSync(path.join(outDir, d), { recursive: true });
  const got = new Map<string, string | null>();
  let bytes = 0;
  const fetchTo = async (u: string, dir: string, ext: string): Promise<string | null> => {
    if (got.has(u)) return got.get(u)!;
    let local: string | null = null;
    try {
      const r = await p.request.get(u, { timeout: 15_000 });
      const body = await r.body();
      if (r.ok() && bytes + body.length < 60e6) {
        bytes += body.length;
        const type = r.headers()['content-type'] || '';
        const x = /svg/.test(type)
          ? '.svg'
          : /png/.test(type)
            ? '.png'
            : /webp/.test(type)
              ? '.webp'
              : /avif/.test(type)
                ? '.avif'
                : /gif/.test(type)
                  ? '.gif'
                  : /jpe?g/.test(type)
                    ? '.jpg'
                    : ext;
        const name = `${got.size}${x}`;
        fs.writeFileSync(path.join(outDir, dir, name), body);
        local = at + dir + '/' + name;
      }
    } catch {
      // a picture that will not come stays a link
    }
    got.set(u, local);
    return local;
  };
  const home = async (html: string) => {
    const urls = new Set<string>();
    for (const m of html.matchAll(/(?:src="|url\(&quot;|url\(")(https?:[^"&)]+)/g)) urls.add(m[1]);
    let out = html;
    for (const u of urls) {
      const local = await fetchTo(u.replace(/&amp;/g, '&'), 'assets', '.img');
      if (local) out = out.split(u).join(local);
    }
    return out;
  };
  const write = (file: string, html: string) => {
    fs.writeFileSync(path.join(outDir, 'html', file), html);
    return at + 'html/' + file;
  };
  const parts: SitePart[] = [];
  for (const [i, f] of frozen.entries()) {
    const name = i === 0 && f.heading === 'header' ? 'header' : `part-${i}`;
    const elements = [];
    for (const [j, e] of f.elements.entries()) elements.push({ ...e, html: write(`${name}-${j + 1}.html`, await home(e.html)) });
    parts.push({ heading: f.heading, text: f.text, x: f.x, y: f.y, w: f.w, h: f.h, html: write(`${name}.html`, await home(f.html)), elements });
  }
  // the page's own fonts: @font-face rules of the families it uses, from every sheet (fetched when on another origin)
  const used = new Set(families.map((f) => f.toLowerCase()));
  const faces: string[] = [];
  for (const sh of sheets) {
    let text = sh.text ?? '';
    if (sh.href)
      try {
        const r = await p.request.get(sh.href, { timeout: 15_000 });
        if (r.ok()) text = await r.text();
      } catch {
        continue;
      }
    for (const face of text.match(/@font-face\s*{[^}]*}/g) ?? []) {
      const family = /font-family:\s*["']?([^;"']+)/.exec(face)?.[1]?.trim();
      if (!family || !used.has(family.toLowerCase()) || faces.length >= 80) continue;
      let rule = face;
      for (const m of face.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
        if (m[1].startsWith('data:')) continue;
        const abs = new URL(m[1], sh.href || p.url()).href;
        const local = await fetchTo(abs, 'fonts', path.extname(new URL(abs).pathname) || '.woff2');
        rule = rule.split(m[0]).join(local ? `url("${local}")` : `url("${abs}")`);
      }
      faces.push(rule);
    }
  }
  let fonts: string | undefined;
  if (faces.length) {
    fs.writeFileSync(path.join(outDir, 'fonts.css'), faces.join('\n') + '\n');
    fonts = at + 'fonts.css';
  }
  return { parts, ...(fonts ? { fonts } : {}) };
}
