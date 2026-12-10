// A video drawn by the native engine (an experiment, `render engine=native`): each frame's display list
// (bench/native-render/moga/display-list.ts) painted on the GPU by mogapaint (bench/native-render/vello, built with
// `cargo build --release`) and streamed as raw RGBA into the same encoder and sound mix as a render through the stage.
// No Chromium; about 5 times faster than the stage's export (bench/native-render/README.md). Scale, crop (an element
// alone) and transparency as the stage's export does them. Code layers it does not draw (the stage's export does).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Effect } from 'effect';
import { MG, REPO, type Project, type Target } from './project.ts';
import { ffmpeg } from './ffmpeg.ts';
import { mixSounds } from './sound-mix.ts';
import { ENCODE_DEFAULTS, encodeArgs, frameCrop, pixelFormat } from './encode.ts';
import { ensureFonts } from './native-fonts.ts';
import { RenderError, type Progress } from './render-jobs.ts';
import type { VideoOptions, VideoResult } from './render.ts';

/** The painter: MOGA_MOGAPAINT, or the one built in the repository. */
const painter = () => process.env.MOGA_MOGAPAINT || path.join(REPO, 'bench/native-render/vello/target/release/mogapaint');

/** Several videos one after another, as Renderer.videosE renders them; progress counts frames across all of them. */
export function nativeVideosE(project: Project, items: { target: Target; options: VideoOptions }[], onFrame?: Progress) {
  return Effect.tryPromise({
    try: async () => {
      const sizes = items.map(({ target, options }) => {
        const r = options.range ?? MG.frameRange(project.compiled(target));
        return r.toFrame - r.fromFrame;
      });
      const total = sizes.reduce((a, b) => a + b, 0);
      const out: VideoResult[] = [];
      for (const [k, { target, options }] of items.entries()) {
        const base = sizes.slice(0, k).reduce((a, b) => a + b, 0);
        out.push(await nativeVideo(project, target, { ...options, onFrame: onFrame && ((done) => onFrame(base + done, total)) }));
      }
      return out;
    },
    catch: (e) => new RenderError({ message: `native engine: ${(e as Error)?.message || e}` }),
  });
}

async function nativeVideo(project: Project, target: Target, o: VideoOptions): Promise<VideoResult> {
  if (!fs.existsSync(painter())) throw new Error(`no painter at ${painter()}: cargo build --release in bench/native-render/vello`);
  const c = project.compiled(target);
  if ([c, ...Object.values(c.nested ?? {})].some((x) => x.groups.some((g) => g.layers.some((l) => l.type === 'code'))))
    throw new Error('it does not draw code layers yet: render with engine "page"');
  const { frameAt, loadNatives } = await import('../bench/native-render/moga/display-list.ts');
  await loadNatives(project.dir);
  const range = o.range ?? MG.frameRange(c);
  const total = range.toFrame - range.fromFrame;
  const fast = !!o.fast;
  const t0 = Date.now();
  const ext = path.extname(o.out);
  const partial = path.join(path.dirname(o.out), `.${path.basename(o.out, ext)}.${process.pid}-native.partial${ext}`);
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  try {
    const { width: w, height: h, fps } = c.meta;
    const k = o.scale ?? 1;
    // as the stage's export: scaled, then cut to the element's box (or to even sides)
    const crop = frameCrop(w, h, k, o.crop);
    const vf = [
      ...(k !== 1 ? [`scale=${Math.round(w * k)}:${Math.round(h * k)}:flags=lanczos`] : []),
      ...(crop ? [`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`] : []),
    ];
    const work = fs.mkdtempSync(path.join(path.dirname(o.out), '.native-'));
    // transparent: painted over nothing, its alpha kept (straight, as ffmpeg's rgba is)
    const paint = spawn(painter(), [work, '--raw', '--fonts', ensureFonts(), ...(o.alpha ? ['--matte', '#00000000'] : [])], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const enc = spawn(ffmpeg(), [
      '-y',
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${w}x${h}`,
      '-framerate',
      String(fps),
      '-i',
      '-',
      ...(vf.length ? ['-vf', vf.join(',')] : []),
      ...encodeArgs(fps, fast, o.encode, !!o.alpha),
      '-pix_fmt',
      pixelFormat(o.encode?.codec, !!o.alpha),
      partial,
    ]);
    paint.stdout.pipe(enc.stdin);
    let errs = '';
    paint.stderr.on('data', (d) => (errs += d));
    enc.stderr.on('data', (d) => (errs += d));
    const ended = (p: typeof paint | typeof enc) => new Promise<number | null>((r) => p.on('close', r));
    const [painted, encoded] = [ended(paint), ended(enc)];
    // frames counted as the painter's output passes a frame's bytes
    let bytes = 0;
    paint.stdout.on('data', (d: Buffer) => {
      bytes += d.length;
      o.onFrame?.(Math.min(total, Math.floor(bytes / (w * h * 4))), total);
    });
    paint.stdin.on('error', () => {});
    for (let f = range.fromFrame; f < range.toFrame; f++) {
      if (!paint.stdin.write(JSON.stringify(frameAt(c, f, o.theme)) + '\n')) await new Promise((r) => paint.stdin.once('drain', r));
    }
    paint.stdin.end();
    const [pc, ec] = await Promise.all([painted, encoded]);
    fs.rmSync(work, { recursive: true, force: true });
    if (pc || ec) throw new Error(errs.trim().split('\n').slice(-3).join(' ') || `painter ${pc}, encoder ${ec}`);
    if (c.meta.sounds?.length)
      await mixSounds(
        project.dir,
        partial,
        c.meta.sounds,
        range.fromFrame / fps,
        total / fps,
        o.encode?.audio ?? ENCODE_DEFAULTS[fast ? 'draft' : 'final'].audio,
      );
    fs.renameSync(partial, o.out);
    const size = crop ?? { w: Math.round(w * k), h: Math.round(h * k) };
    return {
      out: o.out,
      width: size.w,
      height: size.h,
      fromFrame: range.fromFrame,
      toFrame: range.toFrame,
      frames: total,
      rendered: total,
      cached: 0,
      seconds: +((Date.now() - t0) / 1000).toFixed(1),
    };
  } finally {
    fs.rmSync(partial, { force: true });
  }
}
