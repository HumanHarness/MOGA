// Browser and Node entry point for the flat tagged-cut tracer. Times between element start/end,
// props, eases and tokens come from exactly the same compiled timeline as the page stage.
import { clamp, groupsAt, layerLive, layerProps } from '../../../../core/core.ts';
import { params } from '../../../../runtime/props.ts';
import type { Compiled } from '../../../../core/types.ts';

export type Samples = { timeBase: string; pts: number[]; frames: number[]; sha256: string };
export type Sources = Record<string, Samples>;
export type Box = { id: string; x: number; y: number; w: number; h: number; scale: number; rotate: number; opacity: number };
export type Element = Box &
  (
    | { type: 'video'; src: string; sample: number; pts: number; timeBase: string }
    | { type: 'shape'; fill: string }
    | { type: 'code'; html: string; localFrame: number; params: Record<string, unknown>; seed: number }
  );
export type FramePlan = {
  revision: string;
  frameIndex: number;
  fps: number;
  width: number;
  height: number;
  background: string;
  elements: Element[];
};

const flatProps = ['x', 'y', 'w', 'h', 'scale', 'rotate', 'opacity', 'z', 'blur'];
const allowed: Record<string, Set<string>> = {
  video: new Set([...flatProps, 'src', 'in', 'start', 'rate']),
  shape: new Set([...flatProps, 'fill']),
  code: new Set([...flatProps, 'html', 'seed', 'drive', 'start']),
};

export function planFrame(c: Compiled, sources: Sources, revision: string, frameIndex: number): FramePlan {
  if (!Number.isSafeInteger(frameIndex) || frameIndex < 0 || frameIndex >= c.frames) throw new RangeError('frameIndex outside composition');
  const { fps, width, height, background, theme } = c.meta;
  if (c.groups.length !== 1 || c.groups[0].camera || !/^#[0-9a-f]{6}$/i.test(background ?? ''))
    throw new Error('tracer needs a flat composition with an RGB ground');
  const t = frameIndex / fps;
  const elements: Element[] = [];
  for (const { group } of groupsAt(c, t)) {
    for (const l of group.layers) {
      if (!layerLive(l, group, t)) continue;
      const own = t - l.start;
      const p = layerProps(l, own, c, theme);
      const box = { id: l.id, x: p.x, y: p.y, w: p.w, h: p.h, scale: p.scale, rotate: p.rotate, opacity: clamp(p.opacity) };
      for (const prop of Object.keys(p)) {
        if (!allowed[l.type]?.has(prop) && !(l.type === 'code' && prop.startsWith('param:'))) throw new Error(`unsupported tracer prop ${l.id}.${prop}`);
      }
      if (p.z || p.blur || l.fixed || l.idle || l.motionBlur) throw new Error('tracer needs flat elements in document order');
      if (p.opacity <= 0.001 || p.scale <= 0.001) continue;
      if (l.type === 'video') {
        const src = String(p.src).replace(/^\/media\//, 'media/');
        const s = sources[src];
        if (!s?.frames.length) throw new Error('missing source index for ' + src);
        // runtime.paintFootage asks /footage for this still at composition fps. Its index maps to a real source sample.
        const seconds = Number(p.in ?? 0) + Math.max(0, own - Number(p.start ?? 0)) * Number(p.rate ?? 1);
        const still = Math.floor(seconds * fps + 1e-6);
        const sample = s.frames[clamp(still, 0, s.frames.length - 1)]!;
        elements.push({ ...box, type: 'video', src, sample, pts: s.pts[sample]!, timeBase: s.timeBase });
      } else if (l.type === 'shape') {
        elements.push({ ...box, type: 'shape', fill: p.fill });
      } else if (l.type === 'code' && p.drive === 'seek') {
        const localFrame = Math.round(Math.max(0, own - Number(p.start ?? 0)) * fps);
        elements.push({ ...box, type: 'code', html: p.html, seed: Number(p.seed) || 1, localFrame, params: params(p) });
      } else throw new Error('unsupported tracer element ' + l.id);
    }
  }
  return { revision, frameIndex, fps, width, height, background: background!, elements };
}
