// The key of a baked preview frame (runtime/baked.ts, ops/registry/bake.ts): frame n of a composition, by what its
// groups paint there and the frames of the compositions nested in it that show (core/frame-keyer.ts), its tokens and
// theme. An edit leaves every frame it does not touch with its key, so only the frames it changed are baked again and,
// until they are, their stretch plays live. Worked out the same in Node and in the stage page, so it names no file
// stamps and no stage code: a media file changed in place, or a new stage, needs the stretch baked again by hand.
// FNV-1a twice over, 16 hex digits: a fingerprint, not a secret.
import type { Compiled, CompiledGroup } from './types.ts';
import { frameKeyer } from './frame-keyer.ts';

// 1: per-frame keys (the frames of a segment are keyed one by one, then together: bakeSegmentKeyer)
const BAKE_VERSION = 1;

export function fingerprint(v: unknown): string {
  const s = JSON.stringify(v) ?? '';
  let a = 0x811c9dc5,
    b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ ch, 0x5bd1e995);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** Frame n's baked key, for the film c in a theme. */
export function bakeFrameKeyer(c: Compiled, theme: string): (n: number) => string {
  const own = c.doc.components || {};
  const drawn = (s: CompiledGroup) => [
    // A grade now captures motion blur inside its canvas. Discard the old sharp frames of graded groups.
    ...(s.layers.some((l) => l.type === 'adjustment') ? ['graded-blur-v2'] : []),
    [...new Set(s.layers.filter((l) => l.type === 'component').map((l) => String(l.props.tag)))].map((tag) => [tag, own[tag]?.v, own[tag]?.props]),
  ];
  const m = c.meta;
  return frameKeyer(c, {
    hash: fingerprint,
    head: fingerprint([BAKE_VERSION, m.width, m.height, m.fps, m.background, m.fonts, c.tokens, theme]),
    nestedHead: (k) => fingerprint(k.meta),
    extra: drawn,
    theme,
  });
}

// 1: a second of film per segment, H.264 4:2:0, one key frame (ops/registry/bake.ts)
const SEGMENT_VERSION = 1;

/** Baked segments: second s of the film is one video of its frames from s·fps (core/bake-key.ts keys each frame), named
 * by the keys of all of them, so an edit re-bakes only the seconds it touched. */
/** A second's segment key; `motion` the preview's motion blur (runtime/depth.ts) and `scale` its size (1, or 0.5 for
 * the preview's half resolution), named only when not full, so the segments baked before they were settings keep their
 * names. */
export function bakeSegmentKeyer(c: Compiled, theme: string, motion = 'full', scale = 1): (s: number) => string {
  const key = bakeFrameKeyer(c, theme);
  const how = [...(motion === 'full' ? [] : [motion]), ...(scale === 1 ? [] : ['scale', scale])];
  const fps = Math.round(c.meta.fps);
  return (s) => {
    const keys: string[] = [];
    for (let n = s * fps; n < Math.min(c.frames, (s + 1) * fps); n++) keys.push(key(n));
    return fingerprint(['segment', SEGMENT_VERSION, keys, ...how]);
  };
}
/** How many seconds (segments) the film has. */
export const bakeSeconds = (c: Compiled) => Math.ceil(c.frames / Math.round(c.meta.fps));
