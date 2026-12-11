// What a stage is loaded with, in the tab (DP9): a target's document and tokens, the way the desktop stage server
// answers /api/stage. Pure: the engine worker builds it, and the page's stage shows it (stage.ts).
import type { Project, Target } from '../../ops/project.ts';
import { inlineMedia, mediaPaths } from './inline.ts';

export type Theme = 'light' | 'dark';
export type ExportMedia = Record<string, 'image' | 'video'>;
export type StageMeta = { duration: number; fps: number; width: number; height: number; mediaHashes?: Record<string, string> };
/** A picture as its RGBA pixels, row after row (ImageData's layout). */
export type Pixels = { width: number; height: number; data: ArrayBuffer };

/** What an encode is asked: frames [from, to) at `scale`, `width`×`height` (even), timed from frame `first`, at the
 * rate control the export's Mediabunny would choose (a quantizer where the encoder takes one, else a bitrate). */
export type EncodeJob = {
  from: number;
  to: number;
  first: number;
  fps: number;
  scale: number;
  width: number;
  height: number;
  bitrate: number;
  quantizer: number | null;
  /** Lossless preview frames available at each offset; null requests a new capture. */
  pictures?: (Blob | null)[];
};
/** A frame encoded: key frame or not, its time and length (µs) and its bytes (AVC, length-prefixed). */
export type EncodedPacket = { key: boolean; t: number; d: number; data: ArrayBuffer };

/** Frames encoded in the stage: their packets in order and the decoder's description (avcC). */
export type Encoded = { pictures?: { n: number; blob: Blob }[]; packets: EncodedPacket[]; description?: ArrayBuffer };

/** What a stage is loaded with: the document and tokens, where its project is served in the tab (`/p/<id>`, or '' for
 * the one the tab started with) and the media/… files it names, which the page hands to its sandboxed stage. */
/** motion: how motion blur is drawn (runtime/depth.ts), full when left out. */
export type StagePayload = {
  doc: { meta?: { width?: number; height?: number } };
  tokens: unknown;
  base?: string;
  media?: string[];
  /** A formal export identifies the exact media blobs handed to this stage before reusing their pictures. */
  fingerprintMedia?: ExportMedia;
  motion?: string;
  /** Set for a preview bake. The output's pixel size is chosen separately when capturing frames. */
  previewScale?: number;
  group?: string;
};

/** Where a project is served in the tab: set by the engine (moga.ts), which knows which project it started with. */
let baseOf: (dir: string) => string = () => '';
export const setStageBase = (f: (dir: string) => string) => void (baseOf = f);

/** What the renderer and the checks drive: a stage in this page, or the page's from the engine worker. */
export type Stage = {
  readonly errors: string[];
  meta: StageMeta;
  scale: number;
  reload(payload: StagePayload, scale?: number): Promise<void>;
  evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  waitForFunction(fn: () => unknown, o?: { timeout?: number }): Promise<void>;
  addScriptTag(o: unknown): Promise<void>;
  capture(n: number, scale?: number, alpha?: boolean): Promise<HTMLCanvasElement | OffscreenCanvas>;
  /** Frame n's picture as RGBA pixels: what an export encodes, with no canvas between (export.ts). */
  pixels(n: number, scale?: number, alpha?: boolean): Promise<Pixels>;
  /** Frames painted and encoded to H.264 in the stage, never read back (a bake, export.ts encodeInStages). */
  encode?(job: EncodeJob, signal?: AbortSignal): Promise<Encoded>;
  close(): Promise<void>;
};

/** A code element's page in a document with the files it names under /media/ as data: URLs: the page is of no origin
 * (sandboxed), so the service worker that serves this origin's /media/ never sees what it asks for. */
export function inlineCode<T>(v: T, dir: string, changed?: () => void): T {
  if (Array.isArray(v)) return v.map((x) => inlineCode(x, dir, changed)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as { type?: unknown; props?: { html?: unknown } };
  if (o.type === 'code' && typeof o.props?.html === 'string') {
    const html = inlineMedia(o.props.html, dir);
    if (html !== o.props.html) changed?.();
    return { ...o, props: { ...o.props, html } } as T;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inlineCode(x, dir, changed)])) as T;
}

/** The document and tokens the stage needs for a target, the way the desktop stage server answers /api/stage. */
export function stagePayload(project: Project, tg: Target, theme?: Theme) {
  const doc = inlineCode(tg.asset ? project.assetDoc(tg.asset, tg.lang) : project.stageDoc(tg.composition || '', tg.lang), project.dir);
  if (theme) doc.meta = { ...doc.meta, theme };
  return docPayload(project, doc, tg.asset ? project.tokens() : project.tokensFor(tg.composition));
}

/** A document (a target's, or one made on the spot) with what a stage needs to show it: tokens, where, which media. */
export function docPayload<D extends StagePayload['doc']>(project: Project, doc: D, tokens: unknown) {
  return { doc, tokens, base: baseOf(project.dir), media: mediaPaths(doc) };
}
