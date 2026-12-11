// The frame cache's keys (docs/decisions/0005-typescript-and-effect-render-pipeline.md, "Frame cache"): a frame's key
// names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { REPO } from './project.ts';
import { frameKeyer } from '../core/frame-keyer.ts';
import type { Compiled, CompiledGroup } from '../core/types.ts';
import type { StagePreview } from './stage-query.ts';

// 8: evaluated layer placement, including the previous sample for motion blur.
const CACHE_VERSION = 8;
const STAGE_FILES = [
  'stage.html',
  'runtime.ts',
  'protocol.ts',
  'adjust.ts',
  'batch.ts',
  'depth.ts',
  'props.ts',
  'm3e.css',
  '../core/core.ts',
  '../core/placement.ts',
  '../core/relative.ts',
  '../core/grade.ts',
].map((f) => `runtime/${f}`);
let stageHash: string | undefined;
const stageCodeHash = () =>
  (stageHash ??= crypto
    .createHash('sha1')
    .update(STAGE_FILES.map((f) => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\0'))
    .digest('hex'));
const sha1 = (v: unknown) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex');

/**
 * The files a value names (a picture, a clip, a LUT, a kept site's page or fonts: a path in the project, "/media/x.webp",
 * or a linked file's absolute path), each by its size and age, so a file replaced under the same name renders again.
 * A code layer's own page (its html) names no file of the project's.
 */
function fileStamps(dir: string | undefined, v: unknown, stat: (f: string) => string | undefined): string[] {
  if (!dir) return [];
  const out: string[] = [];
  const walk = (x: unknown, key = '') => {
    if (typeof x === 'string') {
      if (key === 'html' || x.length > 1024 || !(x.startsWith('/') || path.isAbsolute(x))) return;
      const inside = path.resolve(dir, x.replace(/^\/+/, ''));
      const s = (inside.startsWith(dir + path.sep) && stat(inside)) || (path.isAbsolute(x) && stat(x));
      if (s) out.push(`${x}=${s}`);
    } else if (Array.isArray(x)) x.forEach((y) => walk(y));
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) walk(y, k);
  };
  walk(v);
  return out;
}

export function frameKeys(
  c: Compiled,
  frames: number[],
  o: { theme?: 'light' | 'dark'; scale: number; quality: number; alpha?: boolean; dir?: string; preview?: StagePreview },
): string[] {
  // Project.compiled returns one immutable snapshot until a project input changes. Reuse its keyer while every
  // file stamp it read is still current: a picture replaced in place under the same name still renders again.
  const variant = JSON.stringify([o.theme, o.scale, o.quality, o.alpha, o.dir, o.preview]);
  const known = snapshots.get(c)?.get(variant);
  if (known && [...known.stats].every(([f, v]) => stamp(f) === v)) return frames.map(known.key);
  const stats = new Map<string, string | undefined>();
  const stat = (f: string) => {
    if (!stats.has(f)) stats.set(f, stamp(f));
    return stats.get(f);
  };
  const key = keyerOf(c, o, stat);
  let byVariant = snapshots.get(c);
  if (!byVariant) snapshots.set(c, (byVariant = new Map()));
  byVariant.set(variant, { stats, key });
  return frames.map(key);
}

type FrameKeyOptions = Parameters<typeof frameKeys>[2];
const snapshots = new WeakMap<Compiled, Map<string, { stats: Map<string, string | undefined>; key: (n: number) => string }>>();
function stamp(f: string) {
  const s = fs.statSync(f, { throwIfNoEntry: false });
  return s?.isFile() ? `${s.size}-${Math.round(s.mtimeMs)}` : undefined;
}

function keyerOf(c: Compiled, o: FrameKeyOptions, stat: (f: string) => string | undefined) {
  const fps = c.meta.fps;
  // the project's own components a group draws: their code's version and their props' types and defaults, so an edited
  // component renders again where it shows and nowhere else
  const own = c.doc.components || {};
  const drawn = (s: CompiledGroup) =>
    [...new Set(s.layers.filter((l) => l.type === 'component').map((l) => String(l.props.tag)))].map((tag) => [tag, own[tag]?.v, own[tag]?.props]);
  const extra = (s: CompiledGroup) => [
    fileStamps(
      o.dir,
      s.layers.map((l) => l.props),
      stat,
    ),
    drawn(s),
  ];
  const global = sha1({
    v: CACHE_VERSION,
    code: stageCodeHash(),
    meta: { w: c.meta.width, h: c.meta.height, fps, bg: c.meta.background, fonts: fileStamps(o.dir, c.meta.fonts, stat) },
    tokens: c.tokens,
    theme: o.theme || c.meta.theme,
    scale: o.scale,
    group: o.preview?.group || undefined,
    motion: o.preview?.motion === 'full' ? undefined : o.preview?.motion,
    // a PNG with alpha is not the JPEG of the same frame
    quality: o.alpha ? 'alpha' : o.quality,
  });
  // A composition's frame n, by what its groups paint there and, for each nested composition drawn on it, the key of
  // the frame of that composition that shows (nestedTime: its in, start, rate, loop and hold), so an edit to a nested
  // composition renders again only the frames that show what changed. The film and its nested compositions share one
  // keyer each; a composition met again inside itself stands for itself.
  const key = frameKeyer(c, {
    hash: sha1,
    head: global,
    nestedHead: (k) => sha1([k.meta, fileStamps(o.dir, k.meta.fonts, stat)]),
    extra,
    codeScale: o.preview?.previewScale === 1 ? undefined : o.preview?.previewScale,
    theme: o.theme,
  });
  return key;
}
