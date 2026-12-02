// The stage page's window contract (DP2), shared by the renderer, the checks and the Studio preview.
//   window.ready             resolves once the document, fonts and images are loaded
//   window.TOTAL / FRAMES    duration in seconds / whole frames
//   window.renderFrame(t)    paint time t (seconds); window.renderFrameIndex(n) paints frame n exactly; both return a
//                            promise when a video layer is still loading its frame
//   window.MOGA              load(doc, tokens), setTheme(theme), play(t, onFrame) and pause(), and the compiled doc;
//                            inspect(t) once injected
import type { Compiled, Doc, Issue, TokenTree } from '../core/types.ts';

export type Stage = {
  load(doc: Doc, tokens: TokenTree, opts?: { wait?: number }): Promise<void>;
  setTheme(theme: 'light' | 'dark'): void;
  /** Plays from t on the stage's own clock, frame-exact; onFrame hears each frame's time, then null at the end. */
  play(t: number, onFrame?: (t: number | null) => void): Promise<void>;
  /** Stops playing and returns the time of the frame on screen. */
  pause(): number;
  readonly compiled: Compiled;
  readonly theme: 'light' | 'dark';
  inspect?: (t: number) => Issue[];
};

declare global {
  interface Window {
    ready: Promise<void>;
    TOTAL: number;
    FRAMES: number;
    /** Resolves once a video layer's new frame has arrived (undefined when nothing was waited for). */
    renderFrame(t: number): Promise<void> | void;
    renderFrameIndex(n: number): Promise<void> | void;
    MOGA: Stage;
  }
}
