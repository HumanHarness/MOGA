// A TSX composition (compositions/<name>.tsx) as the read operations see it, from the engine's own compiler
// (engine/format, feature `compile`) run as Wasm in Node: its format, each element by id with its kind and time, the
// compiler's findings, and at any time each element drawn and where. Nothing is painted, so no GPU or font is needed;
// a text's size is the compiler's estimate. The module (2.6 MB) is loaded on the first call (ops/format-full.ts).
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath } from '../core/tsx-tree.ts';
import { sourceFiles } from './engine-preview.ts';
import { coded, isErrorCode } from '../core/error-code.ts';
import { load, type Full } from './format-full.ts';
import type { SoundEffectKind } from '../core/sound-effect.ts';

/** One element of a compiled composition. start and duration are seconds, as written (absent when an expression). */
/** composition: the file of the composition it places (`<Intro id="intro" />`). */
/** effectPass, effectPicture: what an effect draws of its own, written nowhere: its extra copy, the group its picture is in. */
export type TsxElement = {
  id: string;
  kind: string;
  effectPass?: boolean;
  effectPicture?: boolean;
  start?: number;
  duration?: number;
  children?: TsxElement[];
  composition?: string;
};

/** A compiler finding: where it is (1-based lines and columns) and, when it is about one, the element and param. */
export type TsxDiagnostic = {
  file?: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  element?: string;
  param?: string;
  expected?: string;
  /** "did you mean", or the supported way to write it */
  suggestion?: string;
};

export type TsxSummary = {
  /** null when the file does not compile (diagnostics say why) */
  composition: { id: string; width: number; height: number; fps: number; duration: number; elements: TsxElement[] } | null;
  diagnostics: TsxDiagnostic[];
  words?: TsxWords[];
  files?: TsxFile[];
  /** the font each text names (engine/format summary.rs `fonts`) */
  fonts?: TsxFile[];
};

/** A file an element names (its src, or a grade's lut), as the source writes it (engine/format summary.rs `Named`). */
export type TsxFile = { element: string; attr: string; name: string };

/** Words a person reads as the source writes them (engine/format `Words`): a <Text>'s, or a parameter's that says
 * `translate: true`. path: `title/text`, `badge/label`, `params/label`; file: none for the composition's own;
 * missing: the language asked has no translation of them. */
export type TsxWords = { source: string; path: string; file?: string; missing?: boolean };

/** An element drawn on a frame (core/preview-boxes.ts PreviewBox): its own box, the matrix to frame pixels, and the
 * box's corners in frame pixels (top left, top right, bottom right, bottom left). */
export type TsxBox = {
  id: string;
  within: string[];
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  matrix: number[];
  quad: [number, number][];
  parent: number[];
  flat: boolean;
  visible: boolean;
  /** drawn at all, on the frame or off it */
  drawn: boolean;
  /** it may paint outside `quad` (engine/format boxes.rs) */
  spills?: boolean;
};

/** The composition at `at` as its files are now, with those it imports and the pages they name. */
export function tsxSources(dir: string, at: string, lang?: string) {
  const file = path.resolve(dir, at);
  // a path this computer wrote (path.join, path.relative) has its own separators: backslashes on Windows
  const rel = at.split(path.sep).join('/');
  if (!isTsxPath(rel) || path.relative(dir, file).startsWith('..') || !fs.existsSync(file))
    throw coded('composition/missing', { name: path.basename(rel, '.tsx') }, `no TSX composition ${rel}`);
  const got = sourceFiles(file, undefined, lang);
  Object.assign(got.files, pagesOf(dir, got.files));
  return got;
}

/** The pages the <Html> elements of `files` name, which the compiler checks them against (engine/format `page_check`):
 * their parameters, and what a page loads or runs that would differ from render to render. */
function pagesOf(dir: string, files: Record<string, string>): Record<string, string> {
  const pages: Record<string, string> = {};
  for (const text of Object.values(files)) {
    if (!text.includes('<Html')) continue;
    for (const [, src] of text.matchAll(/\ssrc=["']([^"':]+)["']/g)) {
      const at = path.resolve(dir, src!);
      if (path.relative(dir, at).startsWith('..')) continue;
      const page = at.endsWith('.html') ? at : path.join(at, 'index.html');
      if (fs.existsSync(page)) pages[page.split(path.sep).join('/')] ??= fs.readFileSync(page, 'utf8');
    }
  }
  return pages;
}

/** The composition at `rel` compiled with the files it imports. Pass proposed source to check an edit before writing it,
 * lang to compile it in another language (`locales/<lang>.json`). */
export async function compileTsx(dir: string, rel: string, proposed?: string, lang?: string): Promise<TsxSummary> {
  const m = await load();
  const got = tsxSources(dir, rel, lang);
  if (proposed !== undefined) got.files[got.entry] = proposed;
  return JSON.parse(m.compile(got.entry, JSON.stringify(got.files), lang)) as TsxSummary;
}

/** Compile a pinned project version without consulting any files in the working project. */
export async function compileTsxSources(entry: string, sources: Record<string, string>): Promise<TsxSummary> {
  const m = await load();
  return JSON.parse(m.compile(entry, JSON.stringify(sources))) as TsxSummary;
}

/** The composition at `rel` as a version has it (`read`: ops/engine-history.ts versionSource), with the files it imports there and the
 * pages it names as they are now, for compileTsxSources and camerasIn. */
export function tsxSourcesAt(dir: string, rel: string, read: (rel: string) => string): { entry: string; files: Record<string, string> } {
  const got = sourceFiles(path.resolve(dir, rel), { root: dir, read });
  return { entry: got.entry, files: { ...pagesOf(dir, got.files), ...got.files } };
}

/** At each time (seconds), every element drawn then and where, in drawing order; the diagnostics instead when the
 * composition does not compile. */
export async function tsxBoxesAt(dir: string, rel: string, times: number[], lang?: string): Promise<{ frames: TsxBox[][] } | { diagnostics: TsxDiagnostic[] }> {
  const m = await load();
  const got = tsxSources(dir, rel, lang);
  return JSON.parse(m.at(got.entry, JSON.stringify(got.files), JSON.stringify(times), lang)) as { frames: TsxBox[][] } | { diagnostics: TsxDiagnostic[] };
}

/** An attribute as the compiler read it: its kind (number, text, switch, keys, expression, colour keys…), its value at
 * the time asked where it is one number, string or switch, and its numeric keyframes ([time, value]). */
export type TsxProp = { name: string; kind: string; value?: number | string | boolean; keys?: [number, number][]; stops?: [number, string | boolean][] };

/** Element `id`'s attributes as the compiler read them, with their values at composition time `t`; null when there is
 * no such element, the diagnostics when the composition does not compile. */
export async function tsxProps(dir: string, rel: string, id: string, t: number): Promise<TsxProp[] | null | { diagnostics: TsxDiagnostic[] }> {
  const m = await load();
  const got = tsxSources(dir, rel);
  return JSON.parse(m.props(got.entry, JSON.stringify(got.files), id, t)) as TsxProp[] | null | { diagnostics: TsxDiagnostic[] };
}

export type ControlTrack = { element: string; attr: string; first: number; offset: number; values: number[] };

/** Evaluate both the bindings and the printed keys against the same imported files. */
export async function controlTracks(dir: string, rel: string, source: string, expected: string) {
  return sampledTracks(dir, rel, expected, (m, entry, sources) => m.control_tracks(entry, sources, source));
}

/** Sample named numeric expressions alone (compiler paths without the composition id), checked like controlTracks. */
export async function expressionTracks(dir: string, rel: string, targets: [string, string][], expected: string) {
  return sampledTracks(dir, rel, expected, (m, entry, sources) => m.expression_tracks(entry, sources, JSON.stringify(targets)));
}

// The engine refuses a bake as JSON with its code (engine/format/src/format/controls.rs refusal).
function refusing(run: () => string) {
  try {
    return run();
  } catch (e) {
    const why = (() => {
      try {
        return JSON.parse((e as Error).message) as { code: string; element: string; attr: string; frame: number | null; message: string };
      } catch {
        return null;
      }
    })();
    if (!why || !isErrorCode(why.code) || !why.code.startsWith('bake/')) throw e;
    throw coded(why.code, { element: why.element, attr: why.attr, frame: why.frame ?? undefined } as never, why.message);
  }
}

async function sampledTracks(dir: string, rel: string, expected: string, sample: (m: Full, entry: string, sources: string) => string) {
  const m = await load();
  const got = tsxSources(dir, rel);
  if (got.files[got.entry] !== expected) throw coded('bake/changed', {}, 'Bake target changed since its preview');
  const sources = JSON.stringify(got.files);
  const { fps, tracks } = JSON.parse(refusing(() => sample(m, got.entry, sources))) as { fps: number; tracks: ControlTrack[] };
  const requests = JSON.stringify(tracks.map((t) => [t.element, t.attr]));
  return {
    fps,
    tracks,
    sources,
    verify(text: string) {
      const candidate = JSON.stringify({ ...got.files, [got.entry]: text });
      return JSON.parse(refusing(() => m.baked_tracks(got.entry, candidate, requests))) as ControlTrack[];
    },
    checkCurrent() {
      if (JSON.stringify(tsxSources(dir, rel).files) !== sources) throw coded('bake/changed', {}, 'Bake target changed since its preview');
    },
  };
}

export async function tsxCameras(dir: string, rel: string, frame = 0): Promise<import('../core/parent-space.ts').CameraPlan> {
  const got = tsxSources(dir, rel);
  return camerasIn(got.entry, got.files, frame);
}
export async function camerasIn(entry: string, sources: Record<string, string>, frame = 0): Promise<import('../core/parent-space.ts').CameraPlan> {
  return JSON.parse((await load()).cameras(entry, JSON.stringify(sources), frame));
}

/** The effects a sound may hold (engine/format/src/sound_effects.rs `KINDS`): each tag with its values' names,
 * ranges, units and defaults, as a Web Audio Modules parameter descriptor writes them. */
export type { SoundEffectKind };
export async function soundEffectKinds(): Promise<SoundEffectKind[]> {
  return JSON.parse((await load()).sound_effects()) as SoundEffectKind[];
}

export async function nodeAttributes(tag: string) {
  return JSON.parse((await load()).node_attributes(tag)) as Record<string, { type: string; keyable: boolean; range?: [number, number] }> | null;
}
