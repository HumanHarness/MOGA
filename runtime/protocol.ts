// The stage page's window contract (DP2), shared by the renderer, the checks and the Studio preview.
//   window.ready             resolves once the document, fonts and images are loaded
//   window.TOTAL / FRAMES    duration in seconds / whole frames, set once a load has painted its first frame
//   window.renderFrame(t)    paint time t (seconds); window.renderFrameIndex(n) paints frame n exactly; both return a
//                            promise when a video layer is still loading its frame
//   window.SETTLE            compositor frames a picture needs after a paint before it shows it all: 1 when an
//                            adjustment element grades in a canvas (its drawing shows a frame later), else 0
//   window.MOGA              load(doc, tokens), setTheme(theme), play(t, onFrame), pause(), scrub(t), complete() and the compiled doc;
//                            inspect(t) once injected
import type { Compiled, Doc, Issue, TokenTree } from '../core/types.ts';

export type Stage = {
  /**
   * Loads a document and paints its first frame; `wait` caps how long that waits for video clips. `live` (the
   * preview) paints it from frames decoded in the page, as scrub does, instead of waiting for stills. `at` is the
   * time painted (default: the time painted last).
   */
  load(doc: Doc, tokens: TokenTree, opts?: { wait?: number; live?: boolean; at?: number }): Promise<void>;
  setTheme(theme: 'light' | 'dark'): void;
  /**
   * Plays from t on the stage's own clock, frame-exact; onFrame hears each frame's time, then null at the end. No frame
   * is skipped: when drawing falls behind, playing stalls (onBuffering true, the sound stops) and goes on at the pace
   * frames are drawn until they come in time again (onBuffering false); meanwhile motion blur is drawn with fewer copies.
   */
  play(t: number, onFrame?: (t: number | null) => void, onBuffering?: (on: boolean) => void): Promise<void>;
  /** Stops playing and returns the time of the frame on screen. */
  pause(): number;
  /**
   * Paints time t, paused, as the playhead is jumped or dragged in the preview: video layers show frames decoded in
   * the page (the same frames their stills show) instead of waiting for stills, the nearest one before t until t's
   * own is decoded. Renders call renderFrame, which waits for stills.
   */
  scrub(t: number): void;
  /**
   * Whether everything the document draws is loaded: the preview loads what is on screen around the frame it shows
   * first, draws that frame, then loads the rest of it.
   */
  complete(): boolean;
  readonly compiled: Compiled;
  readonly theme: 'light' | 'dark';
  inspect?: (t: number) => Issue[];
  /** continuity/handoff at time t, against the frame dt seconds before it (once injected). */
  handoff?: (t: number, dt: number) => Promise<Issue[]>;
  /** Every time a layer starts, at any depth, in the composition's seconds (once injected). */
  starts?: () => number[];
};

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
