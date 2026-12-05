// The key of a baked preview frame (runtime/baked.ts, scripts/bake-heavy.ts): frame n of a composition, by what its
// groups paint there and the frames of the compositions nested in it that show (core/frame-keyer.ts), its tokens and
// theme. An edit leaves every frame it does not touch with its key, so only the frames it changed are baked again and,
// until they are, their stretch plays live. Worked out the same in Node and in the stage page, so it names no file
// stamps and no stage code: a media file changed in place, or a new stage, needs the stretch baked again by hand.
// FNV-1a twice over, 16 hex digits: a fingerprint, not a secret.
import type { Compiled, CompiledGroup } from './types.ts';
import { frameKeyer } from './frame-keyer.ts';

// 1: per-frame keys; JPEGs from the render's frame cache at scale 1, quality 97 (scripts/bake-heavy.ts)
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
