// What both of the engine's routes share: where moga-gpu is, how it is started for a source with pages, and the
// encoder's arguments (ops/engine-draw.ts draws, ops/engine-session.ts keeps one running).
import fs from 'node:fs';
import path from 'node:path';
import { ENCODE_DEFAULTS, type Encode } from './encode.ts';
import { cefEnv, cefFound } from './cef.ts';
import { PAGE_FRAME_BUDGET, within } from './disk-budget.ts';
import { memoryBudget, UI_GIB } from './memory.ts';

/** The drawing pool and the window share already left out of it, in bytes. The child reads live holdings itself. */
export function engineMemoryArgs(budget = memoryBudget()): string[] {
  return ['--memory-budget', String(Math.floor(Math.max(0, budget - UI_GIB) * 2 ** 30)), String(UI_GIB * 2 ** 30)];
}

export const ENGINE_MEMORY_UPGRADE = 'This moga-gpu does not support shared memory admission. Rebuild the engine or update MOGA_GPU.';

const ENGINE = path.resolve(import.meta.dirname, '../engine');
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

/** Values the Studio tuned and has not written: element id → prop → value. */
export type Tune = Record<string, Record<string, unknown>>;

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
