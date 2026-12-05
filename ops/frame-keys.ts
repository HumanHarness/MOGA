// The frame cache's keys (docs/decisions/0005-typescript-and-effect-render-pipeline.md, "Frame cache"): a frame's key
// names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MG, REPO } from './project.ts';
import type { Compiled, CompiledGroup } from '../core/types.ts';

// 7: a nested composition counts only where it can be seen (its keyframed opacity above 0), at its keyframed timing
const CACHE_VERSION = 7;
const STAGE_FILES = ['stage.html', 'runtime.ts', 'protocol.ts', 'adjust.ts', 'm3e.css', '../core/core.ts', '../core/relative.ts', '../core/grade.ts'].map(
  (f) => `runtime/${f}`,
);
let stageHash: string | undefined;
const stageCodeHash = () =>
  (stageHash ??= crypto
    .createHash('sha1')
    .update(STAGE_FILES.map((f) => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\0'))
    .digest('hex'));
const sha1 = (v: unknown) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex');

// what a group paints, whatever time it is placed at: its elements with their windows counted from its start
const sceneKey = (s: CompiledGroup) => {
  const { start: _a, end: _b, startFrame: _c, endFrame: _d, index: _e, children: _f, layers, ...paint } = s;
  return {
    ...paint,
    layers: layers.map(({ start: _s, end: _n, startFrame, endFrame, ...l }) => ({ ...l, from: startFrame - s.startFrame, to: endFrame - s.startFrame })),
  };
};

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
  o: { theme?: 'light' | 'dark'; scale: number; quality: number; alpha?: boolean; dir?: string },
): string[] {
  const fps = c.meta.fps;
  const stats = new Map<string, string | undefined>();
  const stat = (f: string) => {
    if (!stats.has(f)) {
      const s = fs.statSync(f, { throwIfNoEntry: false });
      stats.set(f, s?.isFile() ? `${s.size}-${Math.round(s.mtimeMs)}` : undefined);
    }
    return stats.get(f);
  };
  // the project's own components a group draws: their code's version and their props' types and defaults, so an edited
  // component renders again where it shows and nowhere else
  const own = c.doc.components || {};
  const drawn = (s: CompiledGroup) =>
    [...new Set(s.layers.filter((l) => l.type === 'component').map((l) => String(l.props.tag)))].map((tag) => [tag, own[tag]?.v, own[tag]?.props]);
  const scene = (s: CompiledGroup) => [
    sceneKey(s),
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
    // a PNG with alpha is not the JPEG of the same frame
    quality: o.alpha ? 'alpha' : o.quality,
  });
  // A composition's frame n, by what its groups paint there and, for each nested composition drawn on it, the key of
  // the frame of that composition that shows (nestedTime: its in, start, rate, loop and hold), so an edit to a nested
  // composition renders again only the frames that show what changed. The film and its nested compositions share one
  // keyer each; a composition met again inside itself stands for itself.
  const keyers = new Map<Compiled, (n: number) => string>();
  const open = new Set<Compiled>();
  const keyer = (k: Compiled): ((n: number) => string) => {
    const known = keyers.get(k);
    if (known) return known;
    const kfps = k.meta.fps;
    const hashes = new Map(k.groups.map((s) => [s.id, sha1(scene(s))]));
    const head = k === c ? global : sha1([k.meta, fileStamps(o.dir, k.meta.fonts, stat)]);
    const memo = new Map<number, string>();
    const theme = o.theme || c.meta.theme;
    const fades = new Map<CompiledGroup['layers'][number], CompiledGroup['layers'][number]>();
    // a nested composition counts on a frame where it can be seen: its opacity, keyframes included, above 0 there or a
    // frame either side (a camera's motion blur averages the element over its shutter, up to a frame either way)
    const nestedOn = (g: CompiledGroup, t: number) =>
      g.layers.flatMap((l) => {
        const child = typeof l.props.composition === 'string' ? c.nested?.[l.props.composition] : undefined;
        if (!child || !MG.layerLive(l, g, t)) return [];
        // the element with its opacity alone, so only that prop is worked out at each time
        let fade = fades.get(l);
        if (!fade) fades.set(l, (fade = { ...l, props: { opacity: l.props.opacity }, anim: l.anim.filter((s) => s.prop === 'opacity'), path: undefined }));
        const seen = [t, t - 1 / kfps, t + 1 / kfps].some((x) => Number(MG.layerProps(fade, x - l.start, k, theme).opacity ?? 1) > 0);
        if (!seen) return [];
        const ct = MG.nestedTime(l.props, t - l.start, child);
        const at = ct === null ? null : Math.round(ct * child.meta.fps);
        return [[l.id, at === null ? null : open.has(child) ? l.props.composition : keyer(child)(at)]];
      });
    const key = (n: number) => {
      let v = memo.get(n);
      if (v === undefined) {
        open.add(k);
        const t = n / kfps;
        v = sha1([
          head,
          MG.groupsAt(k, t).map((x) => [
            hashes.get(x.group.id),
            nestedOn(x.group, t),
            x.group.index,
            Math.round(x.lt * kfps),
            x.pin,
            x.inType,
            x.pout,
            x.outType,
          ]),
        ]);
        open.delete(k);
        memo.set(n, v);
      }
      return v;
    };
    keyers.set(k, key);
    return key;
  };
  return frames.map(keyer(c));
}
