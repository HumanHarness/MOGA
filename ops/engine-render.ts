// A render through MOGA's own wgpu engine and the platform's hardware encoder (docs/decisions/media.md#export), for a
// composition the engine draws exactly; anything else keeps the Chromium route in render.ts. Opt-in while the engine is
// a prototype: MOGA_ENGINE_RENDER=1, with moga-gpu built (engine/target/release, or MOGA_GPU).
//
// "Draws exactly" is the engine work's rule: the composition converts (engine/convert.ts) with nothing missing or
// approximated, and `moga-gpu --check` finds nothing to say about the result. The conversion is cached by what the
// compiled composition is, so a project converts again only when it changed.
import crypto from 'node:crypto';
import { Effect } from 'effect';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { Compiled, Range } from '../core/types.ts';
import { ENCODE_DEFAULTS, type Encode } from './encode.ts';
import type { Target } from './project.ts';
import { cefEnv, cefFound } from './cef.ts';
import { PAGE_FRAME_BUDGET } from './disk-budget.ts';

const ENGINE = path.resolve(import.meta.dirname, '../engine');
/** The converter: engine/convert.ts in a checkout, dist/convert.js beside dist/moga.js in a package (the npm package
 * and the desktop app's engine, scripts/npm-package.ts and scripts/engine-build.ts), which carry no engine/ sources. */
export const converter = () => {
  const source = path.join(ENGINE, 'convert.ts');
  return fs.existsSync(source) ? source : path.resolve(import.meta.dirname, '../dist/convert.js');
};

/** What a render through the engine asks: the same as one through Chromium. */
export type EngineAsk = {
  dir: string;
  target: Target;
  compiled: Compiled;
  range: Range;
  out: string;
  theme?: string;
  scale?: number;
  fast?: boolean;
  encode?: Encode;
  alpha?: boolean;
  crop?: unknown;
};

/** The video written (`encoder` names the one used), or why the engine route was not taken. */
export type EngineRender = { frames: number; encoder: string } | { skipped: string };

export const engineBinary = () => process.env.MOGA_GPU ?? path.join(ENGINE, 'target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');

/** moga-gpu built with `--features cef`: MOGA_GPU_PAGES (the desktop app's, on Linux and Windows, where a build with CEF
 * cannot start without it), MOGA_GPU, or engine/target/release. CEF is found at run time (ops/cef.ts). */
export const pagesBinary = () =>
  process.env.MOGA_GPU_PAGES ?? process.env.MOGA_GPU ?? path.join(ENGINE, 'target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');

type SummaryElement = { kind?: string; children?: SummaryElement[] };
/** Whether a composition, as `moga-gpu --summary` tells it, has `<Html>` layers. */
export const hasPages = (elements: SummaryElement[] | undefined): boolean => (elements ?? []).some((e) => e.kind === 'Html' || hasPages(e.children));

/** Whether the source at `file` has `<Html>` layers (it is compiled to tell). */
export function sourceHasPages(file: string): boolean {
  const r = spawnSync(engineBinary(), ['--source', file, '--summary'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  try {
    return hasPages((JSON.parse(r.stdout) as { composition?: { elements?: SummaryElement[] } | null }).composition?.elements);
  } catch {
    return false;
  }
}

/** How moga-gpu is started to draw a source: with `<Html>` layers, the build with CEF drawing them (`--outside cef`,
 * docs/decisions/gpu-engine.md: pages are drawn by CEF, never translated); without, the plain build, so a composition
 * with no page never starts CEF. The desktop app's build finds the CEF the app carries on its library path, as the page
 * server's does (server/pages.ts); a build from source finds the CEF it was built with. With `project`, the frames
 * the pages give are kept in its out/baked/pages/ and read back next time (pageCacheArgs). */
export function engineCommand(pages: boolean, project?: string): { bin: string; outside: string[]; env: NodeJS.ProcessEnv } {
  if (!pages || !fs.existsSync(pagesBinary())) return { bin: engineBinary(), outside: [], env: process.env };
  const cef = process.env.MOGA_DESKTOP === '1' ? cefFound() : undefined;
  return {
    bin: pagesBinary(),
    outside: ['--outside', 'cef', ...(project ? pageCacheArgs(project) : [])],
    env: cef ? { ...process.env, ...cefEnv(cef) } : process.env,
  };
}

/** Where the `<Html>` frames a project's pages gave are kept (engine/src/outside/cache.rs), as moga-gpu takes it: a
 * frame drawn once, by an export or the desktop's preview, is read from there instead of drawn again. */
export const pageCacheArgs = (project: string) => [
  '--page-cache',
  path.join(project, 'out', 'baked', 'pages'),
  '--page-cache-budget',
  String(PAGE_FRAME_BUDGET),
];

/** The colour a render asks for, when it is one only the engine writes (anything but sdr). */
const engineOnly = (a: Pick<EngineAsk, 'encode'>) => (a.encode?.colour && a.encode.colour !== 'sdr' ? a.encode.colour : undefined);

/** Why this render cannot go through the engine, before anything is converted; undefined when it can try. A colour
 * only the engine writes takes the engine route without MOGA_ENGINE_RENDER, since Chromium cannot write it. */
export function engineRefusal(a: EngineAsk): string | undefined {
  if (process.env.MOGA_ENGINE_RENDER !== '1' && !engineOnly(a)) return 'MOGA_ENGINE_RENDER is not 1';
  if (!fs.existsSync(engineBinary())) return `no moga-gpu at ${engineBinary()}`;
  if (!a.target.composition || a.target.lang) return 'only a composition in its own language';
  if (a.alpha || a.crop || (a.scale ?? 1) !== 1) return 'transparency, crops and scales draw through Chromium';
  const codec = a.encode?.codec ?? ENCODE_DEFAULTS[a.fast ? 'draft' : 'final'].codec;
  if (codec !== 'h264' && codec !== 'h265' && codec !== 'prores') return `the engine does not write ${codec}`;
  const ext = path.extname(a.out).toLowerCase();
  if (ext !== (codec === 'prores' ? '.mov' : '.mp4')) return `the engine writes ${codec} into ${codec === 'prores' ? 'a .mov' : 'an MP4'}`;
  return undefined;
}

/** The composition as the engine's source, converted once per compiled composition and theme: its main file, or why
 * the engine cannot draw it exactly. */
/** Values the Studio tuned and has not written: element id → prop → value (runtime/props.ts `tune`). */
export type Tune = Record<string, Record<string, unknown>>;

/** A compiled composition as text for its cache key: a compiled document can point back into itself (moga-promo
 * does), so an object met again is written as a mark, the same mark in the same place every time. */
function fingerprint(compiled: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(compiled, (_, v: unknown) => {
    if (typeof v !== 'object' || v === null) return v;
    if (seen.has(v)) return '[again]';
    seen.add(v);
    return v;
  });
}

export function engineSource(a: Pick<EngineAsk, 'dir' | 'target' | 'compiled' | 'theme'> & { tune?: Tune | null }): { file: string } | { skipped: string } {
  // a render's pin (slideshow@1) lives in the renderer's process only: the converter reads the composition's file, which
  // is what the pin froze unless it was edited in the moment since
  const name = a.target.composition!.replace(/@.*$/, '');
  const theme = a.theme ?? a.compiled.meta.theme ?? 'light';
  const convert = converter();
  const key = crypto
    .createHash('sha256')
    .update(fingerprint(a.compiled))
    .update(theme)
    .update(String(fs.statSync(convert).mtimeMs))
    .digest('hex')
    .slice(0, 16);
  // tuned values change as a slider moves: they are converted every time, into one folder, never kept by their key
  const out = path.join(a.dir, 'out', 'engine', a.tune ? `${name}-tuned` : `${name}-${key}`);
  const report = path.join(out, 'convert.json');
  if (a.tune || !fs.existsSync(report)) {
    const tune = a.tune ? ['--tune', JSON.stringify(a.tune)] : [];
    const r = spawnSync(process.execPath, [convert, a.dir, name, '--out', out, '--theme', theme, ...tune], { encoding: 'utf8' });
    if (r.status) return { skipped: `convert: ${r.stderr.split('\n').find((l) => l.startsWith('Error')) ?? r.status}` };
  }
  const missing = (JSON.parse(fs.readFileSync(report, 'utf8')) as { missing: { why: string }[] }).missing;
  if (missing.length) return { skipped: `the engine does not draw ${[...new Set(missing.map((m) => m.why))].slice(0, 3).join(', ')}` };
  const file = path.join(out, `${name}.tsx`);
  // without the native engine (the preview reads its own diagnostics in Wasm) there is nothing more to check here;
  // a tuned preview's source: the Wasm engine reads its diagnostics as it loads it
  if (!fs.existsSync(engineBinary()) || a.tune) return { file };
  const check = spawnSync(engineBinary(), ['--source', file, '--check'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (check.status) return { skipped: `moga-gpu --check failed (${check.status})` };
  const said = (JSON.parse(check.stdout) as { diagnostics: { message?: string }[] }).diagnostics;
  if (said.length) return { skipped: `moga-gpu --check: ${said[0]?.message ?? 'a diagnostic'}` };
  return { file };
}

// Both native export paths send the same rate, colour and hardware hints to moga-gpu.
export function engineEncodeArgs(e: Encode = {}, fast = false): string[] {
  const d = ENCODE_DEFAULTS[fast ? 'draft' : 'final'];
  const codec = e.codec ?? d.codec;
  return [
    '--codec',
    codec,
    '--colour',
    !e.colour || e.colour === 'sdr' ? 'srgb' : e.colour,
    '--keyframe',
    String(e.keyframe ?? d.keyframe),
    ...(e.bitrate ? ['--bitrate', String(Math.round(e.bitrate))] : ['--crf', String(e.crf ?? d.crf)]),
    ...(codec === 'h265' && e.prioritizeSpeed ? ['--prioritize-speed'] : []),
  ];
}

/** The range drawn by the engine and encoded by the platform's encoder into `a.out`, or why not. Sound is mixed in
 * afterwards by the caller, as for a Chromium render. */
export function engineVideo(a: EngineAsk, onFrame?: (done: number, total: number) => void): Promise<EngineRender> {
  const refused = engineRefusal(a);
  if (refused) return Promise.resolve({ skipped: refused });
  const src = engineSource(a);
  if ('skipped' in src) return Promise.resolve(src);
  const args = [
    '--source',
    src.file,
    '--media',
    a.dir,
    '--from',
    String(a.range.fromFrame),
    '--to',
    String(a.range.toFrame - 1),
    '--encode',
    a.out,
    '--encoder',
    'auto',
    ...engineEncodeArgs(a.encode, a.fast),
  ];
  const total = a.range.toFrame - a.range.fromFrame;
  return new Promise((resolve) => {
    const run = engineCommand(sourceHasPages(src.file), a.dir);
    const p = spawn(run.bin, [...args, ...run.outside], { stdio: ['ignore', 'pipe', 'pipe'], env: run.env });
    let said = '',
      err = '';
    p.stdout.on('data', (b: Buffer) => (said += b));
    p.stderr.on('data', (b: Buffer) => (err += b));
    p.on('error', (x) => resolve({ skipped: `moga-gpu: ${x.message}` }));
    p.on('close', (code) => {
      // "<out>: 120 frames of 1920×1080 with VideoToolbox H.264 (hardware) in …"
      const m = /: (\d+) frames of \S+ with (.+?) in /.exec(said);
      if (code || !m) return resolve({ skipped: `moga-gpu could not encode: ${(err || said).trim().split('\n').at(-1)}` });
      if (Number(m[1]) !== total) return resolve({ skipped: `moga-gpu wrote ${m[1]} frames, not ${total}` });
      onFrame?.(total, total);
      resolve({ frames: total, encoder: m[2] });
    });
  });
}

/** What render.ts reads of a finished encode. */
type EngineDone = { r: { rendered: number; cached: number }; encoded: { code: number; stderr: string } };

/** A render's frames drawn and encoded by the engine when it can (`o.onFrame` told when done), else by `chromium`. A
 * colour only the engine writes never falls back: the render fails with `refuse`, saying why the engine could not. */
export function orEngine<A, E, R>(
  a: EngineAsk & { onFrame?: (done: number, total: number) => void },
  chromium: Effect.Effect<A, E, R>,
  refuse: new (e: { message: string }) => E,
): Effect.Effect<A | EngineDone, E, R> {
  const done = (frames: number): Effect.Effect<A | EngineDone, E, R> =>
    Effect.succeed({ r: { rendered: frames, cached: 0 }, encoded: { code: 0, stderr: '' } });
  return Effect.flatMap(
    Effect.promise(() => engineVideo(a, a.onFrame)),
    (v) => {
      if ('frames' in v) return done(v.frames);
      const only = engineOnly(a);
      if (only) return Effect.fail(new refuse({ message: `${only} is written only by MOGA's engine, which cannot render this: ${v.skipped}` }));
      if (process.env.MOGA_ENGINE_RENDER === '1') console.error(`moga: rendered with Chromium: ${v.skipped}`);
      return chromium;
    },
  );
}
