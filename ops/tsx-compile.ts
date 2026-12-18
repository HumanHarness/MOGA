// A TSX composition (compositions/<name>.tsx) as the read operations see it, from the engine's own compiler
// (engine/format, feature `compile`) run as Wasm in Node: its format, each element by id with its kind and time, the
// compiler's findings, and at any time each element drawn and where. Nothing is painted, so no GPU or font is needed;
// a text's size is the compiler's estimate. The module (2.6 MB) is loaded on the first call, so what only reads, prints
// and syncs (ops/format-load.ts) never carries it: the web version fetches it as its own chunk then, and the Hub's
// Worker leaves it out (hub/engine/build.ts swaps in hub/engine/tsx-compile.ts).
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath } from '../core/tsx-tree.ts';
import { sourceFiles } from './engine-preview.ts';
import { coded, isErrorCode } from '../core/error-code.ts';

type Full = typeof import('../engine/format/dist/full/moga_format.js');
let full: Promise<Full> | undefined;
/** The module, loaded once (ops/colour-config.ts reads colour configurations with it too). */
export const load = () =>
  (full ??= Promise.all([import('../engine/format/dist/full/moga_format.js'), import('../engine/format/dist/full/moga_format_bytes.js')]).then(
    async ([m, bytes]) => {
      // a plain loop, and compiled off this thread: every other request of `moga serve` waits for what runs here, and
      // Uint8Array.from with a callback takes over 100 ms for this many bytes
      const text = atob(bytes.default);
      const wasm = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) wasm[i] = text.charCodeAt(i);
      m.initSync({ module: await WebAssembly.compile(wasm) });
      return m;
    },
  ));

/** One element of a compiled composition. start and duration are seconds, as written (absent when an expression). */
/** composition: the file of the composition it places (`<Intro id="intro" />`). */
export type TsxElement = { id: string; kind: string; start?: number; duration?: number; children?: TsxElement[]; composition?: string };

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
};

/** An element drawn on a frame (core/preview-boxes.ts PreviewBox): its own box, the matrix to frame pixels, and the
 * box's corners in frame pixels (top left, top right, bottom right, bottom left). */
export type TsxBox = {
  id: string;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  matrix: number[];
  quad: [number, number][];
  parent: number[];
  flat: boolean;
  visible: boolean;
};

function files(dir: string, rel: string) {
  const file = path.resolve(dir, rel);
  if (!isTsxPath(rel) || path.relative(dir, file).startsWith('..') || !fs.existsSync(file))
    throw coded('composition/missing', { name: path.basename(rel, '.tsx') }, `no TSX composition ${rel}`);
  return sourceFiles(file);
}

/** The composition at `rel` compiled with the files it imports. Pass proposed source to check an edit before writing it. */
export async function compileTsx(dir: string, rel: string, proposed?: string): Promise<TsxSummary> {
  const m = await load();
  const got = files(dir, rel);
  if (proposed !== undefined) got.files[got.entry] = proposed;
  return JSON.parse(m.compile(got.entry, JSON.stringify(got.files))) as TsxSummary;
}

/** Compile a pinned project version without consulting any files in the working project. */
export async function compileTsxSources(entry: string, sources: Record<string, string>): Promise<TsxSummary> {
  const m = await load();
  return JSON.parse(m.compile(entry, JSON.stringify(sources))) as TsxSummary;
}

/** At each time (seconds), every element drawn then and where, in drawing order; the diagnostics instead when the
 * composition does not compile. */
export async function tsxBoxesAt(dir: string, rel: string, times: number[]): Promise<{ frames: TsxBox[][] } | { diagnostics: TsxDiagnostic[] }> {
  const m = await load();
  const got = files(dir, rel);
  return JSON.parse(m.at(got.entry, JSON.stringify(got.files), JSON.stringify(times))) as { frames: TsxBox[][] } | { diagnostics: TsxDiagnostic[] };
}

/** An attribute as the compiler read it: its kind (number, text, switch, keys, expression, colour keys…), its value at
 * the time asked where it is one number, string or switch, and its numeric keyframes ([time, value]). */
export type TsxProp = { name: string; kind: string; value?: number | string | boolean; keys?: [number, number][]; stops?: [number, string | boolean][] };

/** Element `id`'s attributes as the compiler read them, with their values at composition time `t`; null when there is
 * no such element, the diagnostics when the composition does not compile. */
export async function tsxProps(dir: string, rel: string, id: string, t: number): Promise<TsxProp[] | null | { diagnostics: TsxDiagnostic[] }> {
  const m = await load();
  const got = files(dir, rel);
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
  const got = files(dir, rel);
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
      if (JSON.stringify(files(dir, rel).files) !== sources) throw coded('bake/changed', {}, 'Bake target changed since its preview');
    },
  };
}

export async function tsxCameras(dir: string, rel: string, frame = 0): Promise<import('../core/parent-space.ts').CameraPlan> {
  const m = await load();
  const got = files(dir, rel);
  return JSON.parse(m.cameras(got.entry, JSON.stringify(got.files), frame));
}

/** The effects a sound may hold (engine/format/src/sound_effects.rs `KINDS`): each tag with its values' names,
 * ranges, units and defaults, as a Web Audio Modules parameter descriptor writes them. */
export async function soundEffectKinds(): Promise<SoundEffectKind[]> {
  return JSON.parse((await load()).sound_effects()) as SoundEffectKind[];
}
export type SoundEffectKind = {
  tag: string;
  label: string;
  params: { id: string; label: string; type: 'float' | 'int'; minValue: number; maxValue: number; defaultValue: number; units: string; keys: boolean }[];
  choice?: { id: string; label: string; values: string[] };
};

export async function nodeAttributes(tag: string) {
  return JSON.parse((await load()).node_attributes(tag)) as Record<string, { type: string; keyable: boolean; range?: [number, number] }> | null;
}
