// The key of a baked preview frame (runtime/baked.ts, ops/registry/bake.ts): frame n of a composition, by what its
// groups paint there and the frames of the compositions nested in it that show (core/frame-keyer.ts), its tokens and
// theme. An edit leaves every frame it does not touch with its key, so only the frames it changed are baked again and,
// until they are, their stretch plays live. Worked out the same in Node and in the stage page, so it names no file
// stamps and no stage code: a media file changed in place, or a new stage, needs the stretch baked again by hand.
// FNV-1a twice over, 16 hex digits: a fingerprint, not a secret.
import type { Compiled, CompiledGroup } from './types.ts';
import { groundOf, isClear } from './ground.ts';
import { frameKeyer } from './frame-keyer.ts';
import { previewScaleOf } from './bake-scale.ts';
import { drawnMeta } from './labels.ts';

// 2: evaluated layer placement, including the previous sample for motion blur.
// 3: fractions rounded to a millionth before hashing (fingerprint).
const BAKE_VERSION = 3;

// Node (V8) and the stage page (JavaScriptCore in WebKit, V8 in Chromium) can disagree on the last bit of an eased
// value: u ** 3, Math.sin, Math.cos, Math.atan2, Math.exp. A key that hashed the raw float named a different second on
// each side, so baked seconds the stage asked for were never found and played live. A millionth of a pixel or of a
// scale is far below what changes a frame, and +, *, / and Math.round give the same result everywhere.
const settle = (_: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v);

export function fingerprint(v: unknown): string {
  const s = JSON.stringify(v, settle) ?? '';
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
export function bakeFrameKeyer(c: Compiled, theme: string, previewScale = 1): (n: number) => string {
  const own = c.doc.components || {};
  const drawn = (s: CompiledGroup) => [
    // A grade now captures motion blur inside its canvas (v2), and a graded second bakes with Chromium, the export's
    // renderer, not moga-capture's WebKit, which left out the LUT (v3). Discard the older frames of graded groups.
    ...(s.layers.some((l) => l.type === 'adjustment') ? ['graded-chromium-v3'] : []),
    [...new Set(s.layers.filter((l) => l.type === 'component').map((l) => String(l.props.tag)))].map((tag) => [tag, own[tag]?.v, own[tag]?.props]),
  ];
  const m = c.meta;
  const detail = previewScaleOf(previewScale);
  return frameKeyer(c, {
    hash: fingerprint,
    head: fingerprint([BAKE_VERSION, m.width, m.height, m.fps, m.background, m.fonts, c.tokens, theme]),
    nestedHead: (k) => fingerprint(drawnMeta(k.meta)),
    extra: drawn,
    codeScale: detail === 1 ? undefined : detail,
    theme,
  });
}

// 1: a second of film per segment, H.264 4:2:0, one key frame (ops/registry/bake.ts)
const SEGMENT_VERSION = 1;

/** A second's segment key includes the frames it draws, its motion blur and its encoded size (`scale`).
 * `previewScale` changes a code element's backing buffers, so only frames that draw it need new keys.
 * Full detail keeps the keys of previously baked seconds. */
export function bakeSegmentKeyer(c: Compiled, theme: string, motion = 'full', scale = 1, previewScale = 1, group = ''): (s: number) => string {
  return segmentKeyer(c, bakeFrameKeyer(c, theme, previewScale), motion, scale, group);
}

function segmentKeyer(c: Compiled, key: (n: number) => string, motion: string, scale: number, group: string) {
  const how = [...(group ? ['group', group] : []), ...(motion === 'full' ? [] : [motion]), ...(scale === 1 ? [] : ['scale', scale])];
  const fps = Math.round(c.meta.fps);
  return (s: number) => {
    const keys: string[] = [];
    for (let n = s * fps; n < Math.min(c.frames, (s + 1) * fps); n++) keys.push(key(n));
    return fingerprint(['segment', SEGMENT_VERSION, keys, ...how]);
  };
}
// Project.compiled returns an immutable snapshot until a project input changes. A status poll needs
// the completed segment identities, and a desktop frame preview every frame key. Both stay with the snapshot.
const projectSegments = new WeakMap<Compiled, { variant: string; keys: Map<number, string>; frame?: (n: number) => string }>();

export function projectBakeKeys(c: Compiled, theme: string, motion = 'full', scale = 1, previewScale = 1, group = '') {
  const variant = JSON.stringify([theme, motion, scale, previewScale, group]);
  let entry = projectSegments.get(c);
  if (entry?.variant !== variant) {
    entry = { variant, keys: new Map() };
    projectSegments.set(c, entry);
  }
  const { keys } = entry;
  const memo = entry;
  // The keyer memoizes each evaluated frame. Desktop frame previews ask for every frame on each status poll.
  const frame = (n: number) => (memo.frame ??= bakeFrameKeyer(c, theme, previewScale))(n);
  const compute = segmentKeyer(c, frame, motion, scale, group);
  const segment = (s: number) => {
    const hit = keys.get(s);
    if (hit !== undefined) return hit;
    const value = compute(s);
    if (Number.isInteger(s) && s >= 0 && s < bakeSeconds(c)) keys.set(s, value);
    return value;
  };
  return { frame, segment };
}
/** The preview variant a set of segment keys is for: the Studio hands keys with it, and the stage takes them only while
 * its own theme, motion blur, bake scale, preview scale and open group are the same (runtime/baked.ts). */
export const bakeVariant = (theme: string, motion: string, scale: number, previewScale: number, group: string) =>
  JSON.stringify([theme, motion, scale, previewScale, group]);
/** How many seconds (segments) the film has. */
export const bakeSeconds = (c: Compiled) => Math.ceil(c.frames / Math.round(c.meta.fps));

/** The preview codecs have no alpha. An open group's ancestors paint no ground in its local view. */
export function opaqueBake(c: Compiled, group = ''): boolean {
  const ground = group ? c.groups.find((g) => g.id === group)?.background : groundOf(c.meta.background);
  return !!ground && !isClear(ground);
}
