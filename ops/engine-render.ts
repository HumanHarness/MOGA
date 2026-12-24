// A JSON composition converted to the engine's source for the Studio's preview through the engine (ops/engine-preview.ts),
// and what both of the engine's routes share: where moga-gpu is, how it is started for a source with pages, and the
// encoder's arguments. An export draws only a TSX composition (ops/engine-draw.ts): a project in JSON is migrated to TSX
// (convert_project, run on open by moga serve and MCP), never drawn from its JSON at export (#1497).
//
// "Draws exactly" is the engine work's rule: the composition converts (engine/convert.ts) with nothing missing or
// approximated, and `moga-gpu --check` finds nothing to say about the result. The conversion is cached by what the
// compiled composition is, so a project converts again only when it changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Compiled } from '../core/types.ts';
import { ENCODE_DEFAULTS, type Encode } from './encode.ts';
import type { Target } from './project.ts';
import { cefEnv, cefFound } from './cef.ts';
import { PAGE_FRAME_BUDGET, within } from './disk-budget.ts';
import { memoryBudget, UI_GIB } from './memory.ts';
import { runBeside } from './run-beside.ts';

/** The drawing pool and the window share already left out of it, in bytes. The child reads live holdings itself. */
export function engineMemoryArgs(budget = memoryBudget()): string[] {
  return ['--memory-budget', String(Math.floor(Math.max(0, budget - UI_GIB) * 2 ** 30)), String(UI_GIB * 2 ** 30)];
}

export const ENGINE_MEMORY_UPGRADE = 'This moga-gpu does not support shared memory admission. Rebuild the engine or update MOGA_GPU.';

const ENGINE = path.resolve(import.meta.dirname, '../engine');
/** The converter: engine/convert.ts in a checkout, dist/convert.js beside dist/moga.js in a package (the npm package
 * and the desktop app's engine, scripts/npm-package.ts and scripts/engine-build.ts), which carry no engine/ sources. */
export const converter = () => {
  const source = path.join(ENGINE, 'convert.ts');
  return fs.existsSync(source) ? source : path.resolve(import.meta.dirname, '../dist/convert.js');
};

export const engineBinary = () => process.env.MOGA_GPU ?? path.join(ENGINE, 'target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');

/** moga-gpu built with `--features cef`: MOGA_GPU_PAGES (the desktop app's, on Linux and Windows, where a build with CEF
 * cannot start without it), MOGA_GPU, or engine/target/release. CEF is found at run time (ops/cef.ts). */
export const pagesBinary = () =>
  process.env.MOGA_GPU_PAGES ?? process.env.MOGA_GPU ?? path.join(ENGINE, 'target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');

/** The environment moga-gpu draws in: where MOGA's runtime folder is, whose `stage.html` names the faces a text draws
 * with and beside which the packs' are. The program may be far from it (the desktop app's is in bin/, MOGA_GPU names one
 * anywhere), so it is told rather than left to look (#2724). */
export const engineEnv = (): NodeJS.ProcessEnv => ({ ...process.env, MOGA_RUNTIME: path.resolve(import.meta.dirname, '../runtime') });

type SummaryElement = { kind?: string; children?: SummaryElement[] };
/** Whether a composition, as `moga-gpu --summary` tells it, has `<Html>` layers. */
export const hasPages = (elements: SummaryElement[] | undefined): boolean => (elements ?? []).some((e) => e.kind === 'Html' || hasPages(e.children));

/** How moga-gpu is started to draw a source: with `<Html>` layers, the build with CEF drawing them (`--outside cef`,
 * docs/decisions/gpu-engine.md: pages are drawn by CEF, never translated); without, the plain build, so a composition
 * with no page never starts CEF. It finds the CEF found (ops/cef.ts: the one the desktop app downloaded, or MOGA_CEF_PATH
 * or CEF_PATH) on its library path, as the page server does (server/pages.ts); a build from source with none named finds
 * the CEF beside it. With `project`, the frames
 * the pages give are kept in its out/baked/pages/ and read back next time (pageCacheArgs). */
export function engineCommand(pages: boolean, project?: string): { bin: string; outside: string[]; env: NodeJS.ProcessEnv } {
  if (!pages || !fs.existsSync(pagesBinary())) return { bin: engineBinary(), outside: [], env: engineEnv() };
  const cef = cefFound();
  return {
    bin: pagesBinary(),
    outside: ['--outside', 'cef', ...(project ? pageCacheArgs(project) : [])],
    env: { ...engineEnv(), ...(cef && cefEnv(cef)) },
  };
}

/** Where the `<Html>` frames a project's pages gave are kept (engine/src/outside/cache.rs), as moga-gpu takes it: a
 * frame drawn once, by an export or the desktop's preview, is read from there instead of drawn again. */
export const pageCacheArgs = (project: string) => [
  '--page-cache',
  path.join(project, 'out', 'baked', 'pages'),
  '--page-cache-budget',
  String(within(path.join(project, 'out'), 'pages', PAGE_FRAME_BUDGET)),
];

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

/** A folder a conversion is written into and read from by one call at a time: the last to ask for it. */
const inTurn = new Map<string, Promise<unknown>>();

/** The composition as the engine's source, converted once per compiled composition and theme: what `read` makes of its
 * main file, or why the engine cannot draw it exactly. `read` runs before the next conversion into the same folder. */
export async function engineSource<T>(
  a: {
    dir: string;
    target: Target;
    compiled: Compiled;
    theme?: string;
    tune?: Tune | null;
    /** where the clips and pictures are, when not in `dir` (an older version written out apart: engine-history.ts) */
    files?: string;
  },
  read: (file: string) => T,
): Promise<T | { skipped: string }> {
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
    // where its clips are named from: absolute paths into the project, for an older version
    .update(a.files ? `files:${a.files}` : '')
    .digest('hex')
    .slice(0, 16);
  // tuned values change as a slider moves: they are converted every time, into one folder, never kept by their key
  const out = path.join(a.dir, 'out', 'engine', a.tune ? `${name}-tuned` : `${name}-${key}`);
  const made = (inTurn.get(out) ?? Promise.resolve())
    .catch(() => {})
    .then(() => converted(a, { convert, name, out, theme }))
    .then((r) => ('skipped' in r ? r : read(r.file)));
  inTurn.set(out, made);
  try {
    return await made;
  } finally {
    if (inTurn.get(out) === made) inTurn.delete(out);
  }
}

/** engineSource's conversion, into `out`. */
async function converted(
  a: { dir: string; tune?: Tune | null; files?: string },
  { convert, name, out, theme }: { convert: string; name: string; out: string; theme: string },
): Promise<{ file: string } | { skipped: string }> {
  const report = path.join(out, 'convert.json');
  if (a.tune || !fs.existsSync(report)) {
    const tune = a.tune ? ['--tune', JSON.stringify(a.tune)] : [];
    const files = a.files ? ['--files', a.files] : [];
    const r = await runBeside(process.execPath, [convert, a.dir, name, '--out', out, '--theme', theme, ...tune, ...files]);
    if (r.status !== 0) return { skipped: `convert: ${r.stderr.split('\n').find((l) => l.startsWith('Error')) ?? r.error?.message ?? r.status ?? r.signal}` };
  }
  const missing = (JSON.parse(fs.readFileSync(report, 'utf8')) as { missing: { why: string }[] }).missing;
  if (missing.length) return { skipped: `the engine does not draw ${[...new Set(missing.map((m) => m.why))].slice(0, 3).join(', ')}` };
  const file = path.join(out, `${name}.tsx`);
  // without the native engine (the preview reads its own diagnostics in Wasm) there is nothing more to check here;
  // a tuned preview's source: the Wasm engine reads its diagnostics as it loads it
  if (!fs.existsSync(engineBinary()) || a.tune) return { file };
  // the source is in out/engine: --media is where the project's own fonts are, as its render finds them
  const check = await runBeside(engineBinary(), ['--source', file, '--media', a.dir, '--check'], { env: engineEnv() });
  if (check.status !== 0) return { skipped: `moga-gpu --check failed (${check.status})` };
  const said = (JSON.parse(check.stdout.toString()) as { diagnostics: { message?: string }[] }).diagnostics;
  if (said.length) return { skipped: `moga-gpu --check: ${said[0]?.message ?? 'a diagnostic'}` };
  return { file };
}

// The rate, colour and hardware hints an export sends moga-gpu (ops/engine-draw.ts).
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
