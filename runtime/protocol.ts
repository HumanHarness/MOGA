// The stage page's window contract (DP2), shared by the renderer, the checks and the Studio preview.
//   window.ready             resolves once the document, fonts and images are loaded
//   window.TOTAL / FRAMES    duration in seconds / whole frames, set once a load has painted its first frame
//   window.renderFrame(t)    paint time t (seconds); window.renderFrameIndex(n) paints frame n exactly; both return a
//                            promise when a video layer is still loading its frame
//   window.SETTLE            compositor frames a picture needs after a paint before it shows it all: 1 when an
//                            adjustment element grades in a canvas (its drawing shows a frame later), else 0
//   window.MOGA              load(doc, tokens), setTheme(theme), play(t, onFrame), pause(), scrub(t) and tune(over), and
//                            the compiled doc;
//                            inspect(t) once injected
import type { Compiled, Doc, Issue, TokenTree } from '../core/types.ts';

/** Where the whole frame is in a stage that draws only part of it (the Studio's canvas, studio/features/preview-view.ts):
 * its top left and size in the stage's viewport, whose size the Studio measured them in. */
export type PreviewFrame = { x: number; y: number; width: number; height: number; viewportWidth: number; viewportHeight: number };

/** How a load goes: `progress` hears each of its LOAD_STEPS steps done (compiled, components and colour looks, the
 * elements built, fonts, pictures decoded); the first frame painted after them ends it. */
export type LoadOptions = {
  wait?: number;
  live?: boolean;
  /** A flat capture always paints live. A handed preview uses the original media paths for segment keys. */
  cache?: boolean;
  bakeDoc?: Doc;
  previewScale?: number;
  at?: number;
  /** Which live composition and preview settings the host is loading. Different targets never reuse a view. */
  previewKey?: string;
  /** The host can supersede a load while it is still fetching the next document. */
  isCurrent?: () => boolean;
  progress?: (done: number, total: number) => void;
};
export const LOAD_STEPS = 5;

export type Stage = {
  /** A resized preview plays the seconds baked for its new size. */
  setBakeScale(scale: unknown): void;
  /**
   * Loads a document and paints its first frame; `wait` caps how long that waits for video clips. `live` (the
   * preview) paints it from frames decoded in the page, as scrub does, instead of waiting for stills. `at` is the
   * time painted (default: the time painted last).
   */
  load(doc: Doc, tokens: TokenTree, opts?: LoadOptions): Promise<void>;
  /** Reads the baked index again; with keys (bake_status's, runtime/baked.ts) takes them, null drops them. */
  refreshProxy(): void;
  refreshBake(keys?: import('./baked.ts').HandedKeys | null): void;
  frameParts(parts: import('../core/preview-frames.ts').PreviewFrames[] | null, replace?: boolean): void;
  /** Updates layer geometry for a pick on a frame the preview showed from a baked segment. */
  inspectFrame(t?: number): void;
  setTheme(theme: 'light' | 'dark'): void;
  /** Elements whose nodes the host reads while playing (the followed ones' boxes): they are never drawn into a run's
   * canvas (runtime/batch.ts). */
  keep(ids: string[]): void;
  /** Frames painted, elements painted and those painted as the frame before, since the page loaded (runtime/diag.ts). */
  readonly tally: { frames: number; painted: number; still: number };
  /** What each element cost since costs(true) (runtime/diag.ts costs); costs(false) stops counting. */
  costs(on?: boolean): Record<string, ElementCost>;
  /** Plays from t on the stage's own clock, frame-exact; onFrame hears each frame's time (and whether the page painted
   * it itself, not from a baked picture), then null at the end. */
  play(t: number, onFrame?: (t: number | null, live?: boolean) => void): Promise<void>;
  /** Stops playing and returns the time of the frame on screen. */
  pause(): number;
  /**
   * Paints time t, paused, as the playhead is jumped or dragged in the preview: video layers show frames decoded in
   * the page (the same frames their stills show) instead of waiting for stills, the nearest one before t until t's
   * own is decoded. Renders call renderFrame, which waits for stills.
   */
  scrub(t: number): void;
  /**
   * Values tuned in the Studio and not yet written, by element id and prop ("attr:size", "param:speed"): drawn in place
   * of the document's own at every time from the next paint on, until replaced (null: none). Renders never tune.
   */
  tune(over: Record<string, Record<string, unknown>> | null): void;
  /** Shows an inline composition in its own coordinates in the Studio. An empty id shows the document. */
  viewGroup(id: string): void;
  /**
   * Which adjustment elements grade nothing (by element id): those the Studio's solo or hide leaves out, as an After
   * Effects solo turns off the adjustment layers not soloed. From the next paint on; null grades with all. Renders never
   * call it.
   */
  ungrade(off: ((id: string) => boolean) | null): void;
  readonly compiled: Compiled;
  readonly theme: 'light' | 'dark';
  inspect?: (t: number) => Issue[];
  /** continuity/handoff at time t, against the frame dt seconds before it (once injected). */
  handoff?: (t: number, dt: number) => Promise<Issue[]>;
  /** Every time a layer starts, at any depth, in the composition's seconds (once injected). */
  starts?: () => number[];
};

/** One element's cost over the frames profiled: frames painted, ms of the stage's own work, ms a code layer's page took to
 * draw, frames whose box came out as the frame before. */
export type ElementCost = { n: number; ms: number; waitMs: number; still: number };

declare global {
  interface Window {
    ready: Promise<void>;
    TOTAL: number;
    FRAMES: number;
    SETTLE: number;
    /** Resolves once a video layer's new frame has arrived (undefined when nothing was waited for). */
    renderFrame(t: number): Promise<void> | void;
    renderFrameIndex(n: number): Promise<void> | void;
    MOGA: Stage;
  }
}
