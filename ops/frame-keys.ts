// The frame cache's keys (docs/decisions/0005-typescript-and-effect-render-pipeline.md, "Frame cache"): a frame's key
// names everything that decides its pixels, so a frame whose key is kept is the frame that would render now.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MG, REPO } from './project.ts';
import type { Compiled, CompiledGroup } from '../core/types.ts';

// 5: render pages are flat (no compositing layer per element), so frames drawn before are not the same
// 6: a nested composition is in the key of the frames that draw it, at the frame of it they draw, not in every frame's
const CACHE_VERSION = 6;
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

export type FrameKeyOptions = { theme?: 'light' | 'dark'; scale: number; quality: number | string; alpha?: boolean; dir?: string };

/** A nested composition one frame draws: the composition element, the composition it names, which of its frames, and
 * that frame's key as a composition of its own (its content, files and the compositions nested in it, never the outer
 * film's), so a baked picture of it serves wherever it is drawn at that frame. */
export type DrawnNested = { element: string; composition: string; frame: number; key: string };

/**
 * The keys of a composition's frames, and of each nested composition each frame draws. A nested composition is part of
 * a frame's key only at the frame of it that frame shows, and only where it can be seen (an opacity above 0): editing
 * it renders again just the frames that draw the part of it that changed.
 */
export function compositionKeys(
  c: Compiled,
  frames: number[],
  o: FrameKeyOptions,
): { keys: string[]; nested: DrawnNested[][]; /** a video clip shows (at any depth) */ clips: boolean[] } {
  const theme = o.theme || c.meta.theme;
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
  // what every frame of the film shares: the stage, the tokens, the theme, and how the frame is captured
  const shared = sha1({
    v: CACHE_VERSION,
    code: stageCodeHash(),
    tokens: c.tokens,
    theme,
    scale: o.scale,
    // a PNG with alpha is not the JPEG of the same frame
    quality: o.alpha ? 'alpha' : o.quality,
  });
  // what one composition paints whatever is nested in it: its size, ground and fonts, and each group's content
  const comps = new Map<Compiled, { base: string; groups: Map<string, string>; frames: Map<number, { key: string; nested: DrawnNested[]; clips: boolean }> }>();
  const of = (x: Compiled) => {
    let k = comps.get(x);
    // its meta but what is only named or heard (a title, a label, an icon, where it came from, its sounds)
    const { title: _t, label: _l, icon: _i, from: _f, sounds: _s, fonts, ...paints } = x.meta;
    if (!k)
      comps.set(
        x,
        (k = {
          base: sha1({ ...paints, fonts: fileStamps(o.dir, fonts, stat) }),
          groups: new Map(x.groups.map((s) => [s.id, sha1(scene(s))])),
          frames: new Map(),
        }),
      );
    return k;
  };
  const nestedMap = c.nested || {};
  const frameOf = (x: Compiled, n: number, depth: number): { key: string; nested: DrawnNested[]; clips: boolean } => {
    const k = of(x);
    const kept = k.frames.get(n);
    if (kept) return kept;
    const fps = x.meta.fps;
    const t = n / fps;
    const live = MG.groupsAt(x, t);
    const nested: DrawnNested[] = [];
    let clips = live.some((g) => g.group.layers.some((l) => l.type === 'video' && MG.layerLive(l, g.group, t)));
    // a cycle the server let through draws nothing past this depth (runtime/runtime.ts)
    if (depth < 8)
      for (const g of live)
        for (const l of g.group.layers) {
          if (l.type !== 'composition' || !MG.layerLive(l, g.group, t)) continue;
          const child = nestedMap[String(l.props.composition)];
          if (!child) continue;
          const p = MG.layerProps(l, t - l.start, x, theme);
          if (!(Number(p.opacity ?? 1) > 0)) continue;
          const ct = MG.nestedTime(p, t - l.start, child);
          if (ct === null) continue;
          const cn = Math.round(ct * child.meta.fps);
          const inner = frameOf(child, cn, depth + 1);
          clips ||= inner.clips;
          nested.push({ element: l.id, composition: String(l.props.composition), frame: cn, key: inner.key });
        }
    const out = {
      key: sha1([
        shared,
        k.base,
        live.map((g) => [k.groups.get(g.group.id), g.group.index, Math.round(g.lt * fps), g.pin, g.inType, g.pout, g.outType]),
        nested.map((d) => [d.element, d.key]),
      ]),
      nested,
      clips,
    };
    k.frames.set(n, out);
    return out;
  };
  const all = frames.map((n) => frameOf(c, n, 0));
  return { keys: all.map((f) => f.key), nested: all.map((f) => f.nested), clips: all.map((f) => f.clips) };
}

export function frameKeys(c: Compiled, frames: number[], o: FrameKeyOptions): string[] {
  return compositionKeys(c, frames, o).keys;
}
