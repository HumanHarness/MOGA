// The stage page's window contract (DP2), shared by the renderer, the checks and the Studio preview.
//   window.ready             resolves once the document, fonts and images are loaded
//   window.TOTAL / FRAMES    duration in seconds / whole frames
//   window.renderFrame(t)    paint time t (seconds); window.renderFrameIndex(n) paints frame n exactly; both return a
//                            promise when a video layer is still loading its frame
//   window.MOGA              load(doc, tokens), setTheme(theme), and the compiled doc; inspect(t) once injected
import type { Compiled, Doc, Issue, TokenTree } from '../core/types.ts';

export type Stage = {
  load(doc: Doc, tokens: TokenTree): Promise<void>;
  setTheme(theme: 'light' | 'dark'): void;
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
