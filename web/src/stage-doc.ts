// What a stage is loaded with, in the tab (DP9): a target's document and tokens, the way the desktop stage server
// answers /api/stage. Pure: the engine worker builds it, and the page's stage shows it (stage.ts).
import type { Project, Target } from '../../ops/project.ts';
import { inlineMedia } from './inline.ts';

export type Theme = 'light' | 'dark';
export type StageMeta = { duration: number; fps: number; width: number; height: number };

/** What the renderer and the checks drive: a stage in this page, or the page's from the engine worker. */
export type Stage = {
  readonly errors: string[];
  meta: StageMeta;
  scale: number;
  reload(payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }, scale?: number): Promise<void>;
  evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  waitForFunction(fn: () => unknown, o?: { timeout?: number }): Promise<void>;
  addScriptTag(o: unknown): Promise<void>;
  capture(n: number, scale?: number, alpha?: boolean): Promise<HTMLCanvasElement | OffscreenCanvas>;
  close(): Promise<void>;
};

/** A code element's page in a document with the files it names under /media/ as data: URLs: the page is of no origin
 * (sandboxed), so the service worker that serves this origin's /media/ never sees what it asks for. */
export function inlineCode<T>(v: T, dir: string): T {
  if (Array.isArray(v)) return v.map((x) => inlineCode(x, dir)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as { type?: unknown; props?: { html?: unknown } };
  if (o.type === 'code' && typeof o.props?.html === 'string') return { ...o, props: { ...o.props, html: inlineMedia(o.props.html, dir) } } as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inlineCode(x, dir)])) as T;
}

/** The document and tokens the stage needs for a target, the way the desktop stage server answers /api/stage. */
export function stagePayload(project: Project, tg: Target, theme?: Theme) {
  const doc = inlineCode(tg.asset ? project.assetDoc(tg.asset, tg.lang) : project.stageDoc(tg.composition || '', tg.lang), project.dir);
  if (theme) doc.meta = { ...doc.meta, theme };
  return { doc, tokens: tg.asset ? project.tokens() : project.tokensFor(tg.composition) };
}
