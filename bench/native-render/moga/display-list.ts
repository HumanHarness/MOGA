// The seam between MOGA's document and a native painter: a composition, compiled by MOGA's own core, read at a frame
// into a flat list of draw ops in world pixels. The core decides every value (keyframes, eases, tokens, groups); the
// painter only draws. What a tracer does not cover yet is listed in `skipped`, so a parity check knows what to mask.
//   node display-list.ts <project dir> <composition> <from frame> <to frame>   → one JSON line per frame on stdout
// It runs in a page too (vello/web/page/live.ts): there the natives come from registerNatives with sources bundled.
import {
  clamp,
  groupsAt,
  keyedAt,
  layerLive,
  layerProps,
  MOTION_DEFAULTS,
  nestedTime,
  resolve,
  typeTimes,
  TYPE_FADE_FRAMES,
  unitDelays,
} from '../../../core/core.ts';
import { groundOf } from '../../../core/ground.ts';
import { fitNested } from '../../../core/fit.ts';
import { cameraProps, camOf, depthIndex, lensBlur, linePieces, linePoints, nearFade, NO_CAM, project, type Cam } from '../../../core/depth.ts';
import { flatCamera, streak } from '../../../runtime/depth.ts';
import { groupLook } from '../../../runtime/transitions.ts';
import { typedText } from '../../../runtime/typing.ts';
import { params, propsOf } from '../../../runtime/props.ts';
import { kindPath } from '../../../core/shapes.ts';
import { balance, curveTable, gradeOf } from '../../../core/grade.ts';
import type { Compiled, CompiledGroup, CompiledLayer, Segment, Value } from '../../../core/types.ts';

/** A keyframe time as a template writes it: seconds, or "12f" in frames. */
const secs = (at: unknown, fps: number) => (typeof at === 'string' && at.endsWith('f') ? parseFloat(at) / fps : +(at ?? 0) || 0);
type Live = ReturnType<typeof groupsAt>[number];

// a native component's defaults and attrs, typed and resolved (by its attrs object), and which of a layer's props are attr:*
const nativeFixed = new WeakMap<object, { native: unknown; theme: string; tokens: unknown; props: Record<string, any> }>();
const attrKeys = new WeakMap<CompiledLayer, string[]>();
// a group's layers by id, made once a compiled group (a poster's group holds a thousand of them)
const layerIds = new WeakMap<CompiledGroup, Map<string, CompiledLayer>>();
function layerIn(g: CompiledGroup, id: string): CompiledLayer | undefined {
  let m = layerIds.get(g);
  if (!m) layerIds.set(g, (m = new Map(g.layers.map((x) => [x.id, x as CompiledLayer]))));
  return m.get(id);
}

export type Op =
  | { k: 'fill'; color: string; m?: M }
  /** a group of its own: everything up to the matching pop is drawn with alpha, inside clips, faded by a wipe mask (x from, x to) */
  | {
      k: 'push';
      m: M;
      alpha: number;
      clips: Shape[];
      mask?: [number, number];
      fx?: Fx[];
    }
  | { k: 'pop' }
  | {
      k: 'box';
      m?: M;
      clip?: Clip;
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      scale: number;
      opacity: number;
      fill?: string;
      radius: number;
      stroke?: string;
      strokeWidth: number;
      shadow: boolean;
    }
  | {
      k: 'path';
      m?: M;
      clip?: Clip;
      draw?: number;
      drawStart?: number;
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      scale: number;
      opacity: number;
      d: string;
      fill?: string;
      /** SVG fill-opacity: the fill's own alpha, under the element's opacity */
      fillOpacity?: number;
      /** instead of d: `k` of the way between two point tables in defs, turned and stretched as m3e-shape's pointsPath */
      morph?: {
        from: string;
        to: string;
        k: number;
        rotation: number;
        stretch?: string;
      };
      stroke?: string;
      strokeWidth: number;
    }
  | {
      k: 'text';
      m?: M;
      clip?: Clip;
      id: string;
      x: number;
      y: number;
      rotate: number;
      scale: number;
      opacity: number;
      /** a CSS font-family list, as the stage sets it */
      family: string[];
      fontSize: number;
      fontWeight: number;
      color: string;
      align: string;
      /** the box's width (0: as wide as its text) and whether its lines wrap in it */
      w: number;
      wrap: boolean;
      letterSpacing: number;
      spans: Span[];
    };
/** A piece of a text's line, in order: plain text, a unit entering on its own (split, typing), the untyped rest that
 * only keeps its space (hide), or the caret (an inline block 0.07em wide, 1em tall). */
export type Span = {
  t: string;
  o?: number;
  dy?: number;
  sc?: number;
  wt?: number;
  unit?: boolean;
  hide?: boolean;
  caret?: boolean;
};
/** A world-space rounded box the element shows only inside (clipX, clipY: its centre; clipW, clipH, clipR). */
export type Clip = { x: number; y: number; w: number; h: number; r: number };
/** A filter step in screen px, in the order CSS applies them: a Gaussian (std dev x, y), a motion streak (the move, its
 * copies), a perspective warp (screen → source homography, row-major), a colour change (contrast, brightness). */
export type Fx = ['gauss', number, number] | ['streak', number, number, number] | ['warp', ...number[]] | ['color', number, number];
/** A clip shape in the frame's pixels of its own matrix (m, else the push's): a rounded rect, a circle, a polygon. */
export type Shape = {
  rect?: [number, number, number, number];
  r?: number;
  circle?: [number, number, number];
  poly?: number[][];
  m?: M;
  inner?: boolean;
};
/** What a tracer does not draw yet: elements (their ids, in a nested composition's own file when `in` names it), and
 * looks it cannot take out of the Chrome side (todo). */
export type Frame = {
  frame: number;
  width: number;
  height: number;
  /** point tables, by name, that this frame's and later frames' path ops morph between */
  defs?: Record<string, number[]>;
  ops: Op[];
  skipped: { id: string; type: string; in?: string }[];
  todo: string[];
};

// the stage's families (runtime/runtime.ts FONTS; the body's own for sans)
const FONTS: Record<string, string[]> = {
  sans: ['Roboto', 'Noto Sans SC'],
  serif: ['Noto Serif', 'Noto Sans SC'],
  mono: ['JetBrains Mono', 'Noto Sans SC'],
  flex: ['Google Sans Flex Variable', 'Noto Sans SC'],
};
const units = (text: string, by: string) => (by === 'word' ? text.split(/(\s+)/).filter((u) => u !== '') : Array.from(text));

/** A text's line as the stage builds it at lt (runtime/runtime.ts paintLayer, runtime/typing.ts paintTyping). */
function spansOf(l: CompiledLayer, p: Record<string, any>, lt: number, c: Compiled, theme: string): Span[] {
  const full = String(p.text ?? '');
  const g = Array.from(full);
  if (l.typing) {
    const at = typeTimes(full, l.typing, c.meta.fps);
    const out: Span[] = [];
    let shown = 0;
    g.forEach((ch, i) => {
      if (lt < at[i]!) return;
      shown = i + 1;
      const a = clamp(((lt - at[i]!) * c.meta.fps) / TYPE_FADE_FRAMES);
      out.push(a >= 1 ? { t: ch } : { t: ch, o: Math.max(a, 0.15) });
    });
    const typing = shown > 0 && lt < at[g.length - 1]! + 2 / c.meta.fps;
    if (p.caret)
      out.push({
        t: '',
        caret: true,
        o: typing || Math.floor(lt * 2) % 2 === 0 ? 1 : 0,
      });
    if (p.hold === true && shown < g.length) out.push({ t: g.slice(shown).join(''), hide: true });
    return out;
  }
  if (p.split && !p.caret && p.typed === undefined) {
    const us = units(full, String(l.props.split));
    const n = us.filter((u) => !/^\s+$/.test(u)).length;
    const delays = unitDelays(l.props, n, c.tokens);
    let i = 0;
    return us.map((u) => {
      if (/^\s+$/.test(u)) return { t: u };
      const q = layerProps(l, lt - delays[i++]!, c, theme);
      const v = (k: string) => (q[k] === undefined ? MOTION_DEFAULTS[k]! : Number(q[k]));
      return {
        t: u,
        unit: true,
        o: clamp(v('char:opacity')),
        dy: v('char:y'),
        sc: v('char:scale'),
        wt: q['char:fontWeight'] === undefined ? undefined : Number(q['char:fontWeight']),
      };
    });
  }
  if (p.caret || p.typed !== undefined) {
    const shown = typedText(full, p.typed);
    const typing = shown.length < full.length && shown.length > 0;
    const out: Span[] = [{ t: shown }];
    if (p.caret)
      out.push({
        t: '',
        caret: true,
        o: typing || Math.floor(lt * 2) % 2 === 0 ? 1 : 0,
      });
    if (p.typed !== undefined && p.hold === true) out.push({ t: full.slice(shown.length), hide: true });
    return out;
  }
  return [{ t: full }];
}

const none = (c: unknown) => !c || c === 'none' || c === 'transparent';

/** A 2D affine as CSS's matrix(a, b, c, d, e, f): x' = a x + c y + e, y' = b x + d y + f. */
export type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
];
const tr = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const sc = (x: number, y = x): M => [x, 0, 0, y, 0, 0];
const rot = (deg: number): M => {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
};
const isI = (m: M) => m.every((v, i) => Math.abs(v - I[i]!) < 1e-9);

const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
/** A CSS filter list's blur() and contrast()/brightness(), drawn at scale k. */
function cssFx(f: string, k: number): Fx[] {
  const out: Fx[] = [];
  const b = /blur\(([\d.]+)px\)/.exec(f);
  if (b && +b[1]! > 0.05) out.push(['gauss', +b[1]! * k, +b[1]! * k]);
  const c = /contrast\(([\d.]+)\)/.exec(f),
    br = /brightness\(([\d.]+)\)/.exec(f);
  if (c || br) out.push(['color', c ? +c[1]! : 1, br ? +br[1]! : 1]);
  return out;
}

/** A CSS transform list of 2D functions as a matrix; null for a 3D one (perspective, rotateY…: tracer 4). */
function cssMatrix(s: string): M | null {
  let m = I;
  const z: number[] = [];
  for (const [, fn, args] of s.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const a = args!.split(',').map((x) => parseFloat(x));
    if (fn === 'translate') m = mul(m, tr(a[0]!, a[1] ?? 0));
    else if (fn === 'translateX') m = mul(m, tr(a[0]!, 0));
    else if (fn === 'translateY') m = mul(m, tr(0, a[0]!));
    else if (fn === 'scale') m = mul(m, sc(a[0]!, a[1] ?? a[0]!));
    else if (fn === 'rotate') m = mul(m, rot(a[0]!));
    else if (fn === 'rotateY' && Math.abs(Math.sin((a[0]! * Math.PI) / 180)) < 1e-6 && Math.cos((a[0]! * Math.PI) / 180) > 0) continue;
    else if (fn === 'perspective' || fn === 'translateZ') z.push(a[0]!);
    else return null;
  }
  // a turn at rest (cube, flip settled): its perspective and depth moves cancel out
  if (z.length && Math.abs(z.slice(1).reduce((x, y) => x + y, 0)) > 1e-6) return null;
  return m;
}

type M4 = number[]; // row-major 4 × 4, acting on column vectors
const m4 = (a: M4, b: M4): M4 => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[(i >> 2) * 4 + k]! * b[k * 4 + (i & 3)]!, 0));
const t4 = (x: number, y: number, z: number): M4 => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
/** A CSS transform list with 3D functions (cube, flip, tilt) as a 4 × 4 matrix about the frame's centre. */
function css3d(s: string, W: number, H: number): M4 {
  let m = t4(W / 2, H / 2, 0);
  for (const [, fn, args] of s.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const a = args!.split(',').map((x) => parseFloat(x));
    const r = ((a[0] ?? 0) * Math.PI) / 180;
    const f: Record<string, () => M4> = {
      perspective: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / a[0]!, 1],
      scale: () => [a[0]!, 0, 0, 0, 0, a[1] ?? a[0]!, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      translateX: () => t4(a[0]!, 0, 0),
      translateY: () => t4(0, a[0]!, 0),
      translateZ: () => t4(0, 0, a[0]!),
      translate: () => t4(a[0]!, a[1] ?? 0, 0),
      rotateY: () => [Math.cos(r), 0, Math.sin(r), 0, 0, 1, 0, 0, -Math.sin(r), 0, Math.cos(r), 0, 0, 0, 0, 1],
      rotateX: () => [1, 0, 0, 0, 0, Math.cos(r), -Math.sin(r), 0, 0, Math.sin(r), Math.cos(r), 0, 0, 0, 0, 1],
      rotate: () => [Math.cos(r), -Math.sin(r), 0, 0, Math.sin(r), Math.cos(r), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    };
    if (f[fn!]) m = m4(m, f[fn!]!());
  }
  return m4(m, t4(-W / 2, -H / 2, 0));
}
/** The homography taking the four points `from` to `to` (row-major 3 × 3), by solving its eight unknowns. */
function homography(from: number[][], to: number[][]): number[] {
  const A: number[][] = [];
  from.forEach(([x, y], i) => {
    const [u, v] = to[i]!;
    A.push([x!, y!, 1, 0, 0, 0, -u! * x!, -u! * y!, u!]);
    A.push([0, 0, 0, x!, y!, 1, -v! * x!, -v! * y!, v!]);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    [A[c], A[p]] = [A[p]!, A[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = A[r]![c]! / A[c]![c]!;
      for (let j = c; j < 9; j++) A[r]![j]! -= k * A[c]![j]!;
    }
  }
  return [...A.map((r, i) => r[8]! / r[i]!), 1];
}
/** Where a 4 × 4 matrix puts a point of the frame (z 0) on the screen, and how far in front of the eye it stays. */
const proj = (m: M4, x: number, y: number) => {
  const w = m[12]! * x + m[13]! * y + m[15]!;
  return [(m[0]! * x + m[1]! * y + m[3]!) / w, (m[4]! * x + m[5]! * y + m[7]!) / w, w];
};

/** A group's clip-path (circle, inset, polygon in % of the frame) as a shape in frame pixels. */
function clipShape(s: string, W: number, H: number): Shape | null {
  const px = (v: string, of: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * of : parseFloat(v));
  let m;
  if ((m = /^circle\(([\d.]+)px at 50% 50%\)$/.exec(s))) return { circle: [W / 2, H / 2, +m[1]!] };
  if ((m = /^inset\(([^)]*)\)$/.exec(s))) {
    const [t, r, b, l] = m[1]!.trim().split(/\s+/);
    return { rect: [px(l!, W), px(t!, H), W - px(r!, W), H - px(b!, H)] };
  }
  if ((m = /^polygon\(([^)]*)\)$/.exec(s)))
    return {
      poly: m[1]!
        .split(',')
        .map((p) => p.trim().split(/\s+/))
        .map(([x, y]) => [px(x!, W), px(y!, H)]),
    };
  return null;
}

export function frameAt(c: Compiled, frame: number, theme = c.meta.theme || 'light'): Frame {
  const out: Frame = {
    frame,
    width: c.meta.width,
    height: c.meta.height,
    ops: [],
    skipped: [],
    todo: [],
  };
  paintComposition(c, frame / c.meta.fps, I, out, theme, '', 0);
  out.todo = [...new Set(out.todo)];
  if (pendingDefs) {
    out.defs = pendingDefs;
    pendingDefs = undefined;
  }
  return out;
}

/** A composition at time t, drawn through m (its frame's pixels to the output's): its groups as layers of their own. */
function paintComposition(c: Compiled, t: number, m: M, out: Frame, theme: string, name: string, depth: number) {
  const ops = out.ops;
  const W = c.meta.width,
    H = c.meta.height;
  const live = groupsAt(c, t);
  const byId = new Map(live.map((l) => [l.group.id, l]));
  const at = (o: object, mm: M) => (isI(mm) ? o : { ...o, m: mm });
  const paintGroup = (lv: Live, outer: M) => {
    const g = lv.group;
    if (g.shared) out.todo.push('shared depth space');
    const look = groupLook({
      inType: lv.inType,
      outType: lv.outType,
      pin: lv.pin,
      pout: lv.pout,
      W,
      H,
      fps: c.meta.fps,
      inDur: g.transition?.dur || 0.001,
      outDur: nextOf(c, g)?.transition?.dur || 0.001,
    });
    let own = cssMatrix(look.tr);
    // a turn in 3D (cube, flip): the shot is drawn flat and warped onto the quad its corners project to; turned away
    // with backface-visibility hidden, it is not drawn
    let warp: Fx | null = null;
    if (!own) {
      const m = css3d(look.tr, W, H);
      const corners = [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ];
      const to = corners.map(([x, y]) => proj(m, x!, y!));
      if (to.some((q) => q[2]! <= 0)) return;
      const area = to.reduce((a, q, i) => a + q[0]! * to[(i + 1) % 4]![1]! - to[(i + 1) % 4]![0]! * q[1]!, 0);
      if (look.hide === 'hidden' && area <= 0) return;
      const screen = to.map((q) => {
        const [x, y] = [q[0]!, q[1]!];
        return [outer[0] * x + outer[2] * y + outer[4], outer[1] * x + outer[3] * y + outer[5]];
      });
      warp = [
        'warp',
        ...homography(
          screen,
          corners.map(([x, y]) => [outer[0] * x! + outer[2] * y! + outer[4], outer[1] * x! + outer[3] * y! + outer[5]]),
        ),
      ];
      own = I;
    }
    // the group's element: the frame, transformed about its centre, showing only inside itself and its clip-path
    const gm = mul(outer, mul(tr(W / 2, H / 2), mul(own, tr(-W / 2, -H / 2))));
    const clips: Shape[] = [{ rect: [0, 0, W, H], inner: true }];
    const cs = look.clip ? clipShape(look.clip, W, H) : null;
    if (cs) clips.push(cs);
    const mk = /linear-gradient\(90deg, #000 ([-\d.]+)%, transparent ([-\d.]+)%\)/.exec(look.mask);
    // its filters, drawn before its transform scales them: the shot's motion blur and defocus, then a burn to white
    const k = scaleOf(gm);
    const fx: Fx[] = [
      ...(look.sx >= 0.3 || look.round >= 0.05 ? [['gauss', (look.sx + look.round) * k, look.round * k] as Fx] : []),
      ...cssFx(look.filter, k),
      ...(warp ? [warp] : []),
    ];
    ops.push({
      k: 'push',
      m: gm,
      alpha: clamp(look.op),
      clips,
      ...(mk
        ? {
            mask: [(+mk[1]! / 100) * W, (+mk[2]! / 100) * W] as [number, number],
          }
        : {}),
      ...(fx.length ? { fx } : {}),
    });
    // where what an adjustment element grades starts: the group's ground on
    let graded = ops.length;
    const ground = g.background || (g.parent === null ? groundOf(c.meta.background) : '');
    const gc = ground && resolve(ground, c.tokens, theme);
    if (!none(gc)) ops.push({ k: 'fill', color: String(gc), ...(isI(gm) ? {} : { m: gm }) });
    // the world: what the group's camera moves (a flat camera; a lens places in depth: tracer 4)
    const cam = g.camera ? camOf(cameraProps(g.camera, lv.lt, t, c, theme)) : null;
    // a camera with a shutter smears its whole space by the way each element crossed the frame
    const prev =
      cam?.lens && cam.shutter ? camOf(cameraProps(g.camera!, lv.lt - cam.shutter / 360 / c.meta.fps, t - cam.shutter / 360 / c.meta.fps, c, theme)) : null;
    const wm = mul(gm, mul(tr(look.drift || 0, 0), cam && !cam.lens ? (cssMatrix(flatCamera(cam, W, H)) ?? I) : I));
    // fixed elements stay on the frame: before the world's first element they sit under it, after it over it. In a
    // depth space (a lens) every element is placed by its own projection and all of them, fixed ones and the groups
    // that share the space included, stand in one stacking order by depth (runtime/depth.ts placeInDepth)
    type Item = { z: number; i: number; paint: () => void };
    const under: Item[] = [],
      world: Item[] = [],
      over: Item[] = [];
    const lens = cam?.lens ? cam : null;
    let i = 0;
    const collect = (g: CompiledGroup) => {
      for (const ch of g.children) {
        if (ch.group) {
          const sub = byId.get(ch.group);
          if (!sub) continue;
          if (sub.group.shared && lens) {
            collect(sub.group);
            continue;
          }
          const zz = sub.outType === 'uncover' ? 1 : 0;
          world.push({
            z: lens ? Number(depthIndex(lens.lens + lens.z)) + zz : zz,
            i: i++,
            paint: () => paintGroup(sub, wm),
          });
          continue;
        }
        const l = layerIn(g, ch.layer!);
        if (!l) continue;
        if (l.type === 'adjustment') {
          // grades everything painted before it in the group, ground included (core/grade.ts), at its place in order
          if (layerLive(l, g, t)) {
            const p = propsOf(l, t - l.start, c, theme);
            world.push({ z: Math.round((Number(p.z) || 0) * 100), i: i++, paint: () => adjust(p) });
          } else i++;
          continue;
        }
        const list = l.fixed ? (world.length ? over : under) : world;
        if (!layerLive(l, g, t)) {
          i++;
          continue;
        }
        const lt = t - l.start;
        const p = propsOf(l, lt, c, theme);
        const z = Number(p.z) || 0;
        if (!lens) {
          list.push({
            z: Math.round(z * 100),
            i: i++,
            paint: () => paintLayer(l, lt, l.fixed ? gm : wm, p, false, cam ?? NO_CAM, null),
          });
          continue;
        }
        if (l.fixed) {
          list.push({
            z: 10_000_001 + Math.max(0, Math.round(z * 100)),
            i: i++,
            paint: () => paintLayer(l, lt, gm, p, false, lens, prev),
          });
          continue;
        }
        const line = l.type === 'shape' ? linePoints(p.points) : null;
        if (line) {
          for (const piece of linePiecesOf(p, line, lens, W, H))
            list.push({
              z: piece.z,
              i: i,
              paint: () => ops.push(at(piece.op, wm) as Op),
            });
          i++;
          continue;
        }
        const q = project(+p.x || 0, +p.y || 0, z, lens, W, H);
        const seen = nearFade(q.d, lens.lens);
        if (seen <= 0) {
          i++;
          continue;
        }
        if (p.tiltX || p.tiltY) out.todo.push('tilt');
        const placed = {
          ...p,
          x: q.sx,
          y: q.sy,
          rotate: (+p.rotate || 0) - (lens.roll || 0),
          scale: (p.scale ?? 1) * q.s,
          opacity: clamp(Number(p.opacity ?? 1)) * seen,
          idle: 0,
        };
        const zi = Number(p.front) > 0 ? 10_000_000 : Number(depthIndex(p.cardZ === undefined ? q.d : lens.lens + lens.z - Number(p.cardZ)));
        list.push({
          z: zi,
          i: i++,
          paint: () => paintLayer(l, lt, wm, placed, true, lens, prev, p, q.s, q.d),
        });
      }
    };
    collect(g);
    // z-index orders the elements, ties in document order
    const all = lens
      ? [...under, ...world, ...over].sort((a, b) => a.z - b.z || a.i - b.i)
      : [...under, ...world.sort((a, b) => a.z - b.z || a.i - b.i), ...over];
    // a blur swap blurs what is in the shot, not its ground
    const wf = cssFx(look.worldFilter, k);
    if (wf.length) {
      ops.push({ k: 'push', m: I, alpha: 1, clips: [], fx: wf });
      // (a grade under a blur swap takes only what is in the shot, not the ground)
      graded = ops.length;
      out.todo.push('adjustment under a blur swap');
    }
    const adjust = (p: Record<string, any>) => {
      const mix = clamp(Number(p.opacity ?? 1));
      if (mix <= 0) return;
      const gr = gradeOf(p);
      // a .cube under the project (media/…), or a linked one by its absolute path
      const src = p.lut ? String(p.lut) : '';
      const inProject = `${mediaRoot}/${src.replace(/^\/+/, '')}`;
      const lut = src ? (io.exists(inProject) || !io.exists(src) ? inProject : src) : undefined;
      const step = {
        wb: balance(gr.temperature, gr.tint),
        exposure: 2 ** gr.exposure,
        contrast: 1 + gr.contrast,
        saturation: gr.saturation,
        ...(gr.curve ? { curve: Array.from(curveTable(gr.curve), (v) => +v.toFixed(5)) } : {}),
        ...(lut ? { lut } : {}),
        lutMix: gr.lutMix,
        mix,
      };
      ops.splice(graded, 0, { k: 'push', m: I, alpha: 1, clips: [], fx: [['grade', step] as unknown as Fx] });
      ops.push({ k: 'pop' });
    };
    for (const it of all) it.paint();
    if (wf.length) ops.push({ k: 'pop' });
    ops.push({ k: 'pop' });
  };
  const paintLayer = (l: CompiledLayer, lt: number, lm: M, p: Record<string, any>, placed: boolean, cam: Cam, prev: Cam | null, raw = p, qs = 1, qd = 0) => {
    // its filters (runtime/runtime.ts paintLayer, motionBlur; runtime/depth.ts placeInDepth), in screen px: the motion
    // streak, then the blur, drawn on a layer of its own around whatever ops it paints
    const fx = layerFx(l, lt, lm, p, placed, cam, prev, raw, qs, qd);
    if (fx.length) ops.push({ k: 'push', m: I, alpha: 1, clips: [], fx });
    paintOne(l, lt, lm, p, placed);
    if (fx.length) ops.push({ k: 'pop' });
  };
  const layerFx = (
    l: CompiledLayer,
    lt: number,
    lm: M,
    p: Record<string, any>,
    placed: boolean,
    cam: Cam,
    prev: Cam | null,
    raw: Record<string, any>,
    qs: number,
    qd: number,
  ): Fx[] => {
    const fx: Fx[] = [];
    if (+p.opacity <= 0.001 || (p.scale ?? 1) <= 0.001) return fx;
    const z = Number(raw.z) || 0;
    const L = mul(lm, mul(rot(+p.rotate || 0), sc(p.scale ?? 1)));
    const k = scaleOf(L);
    if ((l.motionBlur || (prev && !l.fixed && !raw.points)) && qs) {
      const angle = prev ? cam.shutter! : l.motionBlur === true ? 180 : Number(l.motionBlur) || 0;
      const q = layerProps(l, lt - angle / 360 / c.meta.fps, c, theme);
      const [dx, dy] = angle ? streak(l, raw, q, cam.lens && !prev ? { ...cam, zoom: qs } : cam, prev, W, H) : [0, 0];
      if (Math.hypot(dx, dy) >= 1) {
        const bw = +raw.w || 0,
          bh = +raw.h || 0;
        const taps = bw * bh > 640 * 360 ? 1 : Math.max(5, Math.min(24, Math.round(Math.hypot(dx, dy) / 4) + 2));
        const sx = taps > 1 ? (Math.abs(dx) / (taps - 1)) * 0.5 : Math.abs(dx) * 0.3,
          sy = taps > 1 ? (Math.abs(dy) / (taps - 1)) * 0.5 : Math.abs(dy) * 0.3;
        // the filter is in the element's own px: its turn, scale and the group's matrix carry it to the screen
        if (taps > 1) fx.push(['streak', L[0] * dx + L[2] * dy, L[1] * dx + L[3] * dy, taps]);
        fx.push(['gauss', sx * k, sy * k]);
      }
    }
    // the blur: its own, and the camera's depth of field away from the focus
    const blur = placed
      ? (Number(raw.blur) || 0) + lensBlur(qd, cam)
      : (Number(p.blur) || 0) + (l.fixed ? 0 : cam.aperture * Math.abs(z - cam.focus)) / (l.fixed ? 1 : cam.zoom);
    const screen = placed ? blur : blur * k;
    if (screen > 0.05 * (placed ? 1 : k)) fx.push(['gauss', screen, screen]);
    return fx;
  };
  const paintOne = (l: CompiledLayer, lt: number, lm: M, p: Record<string, any>, placed: boolean) => {
    const bob = l.idle && !placed ? Math.sin(lt * Math.PI * 2 * 0.3 + l.id.length) * 6 : 0;
    const base = {
      id: l.id,
      x: +p.x || 0,
      y: (+p.y || 0) + bob,
      w: +p.w || 0,
      h: +p.h || 0,
      rotate: +p.rotate || 0,
      scale: p.scale ?? 1,
      opacity: Math.min(1, Math.max(0, p.opacity ?? 1)),
    };
    if (base.opacity <= 0.001 || base.scale <= 0.001) return;
    const clip =
      p.clipW && p.clipH
        ? {
            clip: {
              x: +p.clipX || 0,
              y: +p.clipY || 0,
              w: +p.clipW,
              h: +p.clipH,
              r: +p.clipR || 0,
            },
          }
        : {};
    if (l.type === 'shape' || l.type === 'rect') {
      const d = kindPath(p, base.w, base.h) ?? (typeof p.d === 'string' ? p.d : null);
      if (d)
        ops.push(
          at(
            {
              k: 'path',
              ...base,
              ...clip,
              d,
              draw: p.draw === undefined ? undefined : +p.draw,
              drawStart: +p.drawStart || 0,
              fill: none(p.fill) ? undefined : p.fill,
              stroke: none(p.stroke) ? undefined : p.stroke,
              strokeWidth: p.strokeWidth ?? 8,
            },
            lm,
          ) as Op,
        );
      else
        ops.push(
          at(
            {
              k: 'box',
              ...base,
              ...clip,
              fill: none(p.fill) ? undefined : p.fill,
              radius: +p.radius || 0,
              stroke: none(p.stroke) ? undefined : p.stroke,
              strokeWidth: p.strokeWidth ?? 2,
              shadow: !!p.shadow,
            },
            lm,
          ) as Op,
        );
      return;
    }
    if (l.type === 'text') {
      const font = String(p.font || 'sans');
      const { w, h: _h, ...pos } = base;
      ops.push(
        at(
          {
            k: 'text',
            ...pos,
            ...clip,
            family: FONTS[font] ?? [font.replace(/"/g, ''), 'Noto Sans SC'],
            fontSize: +p.fontSize || 16,
            fontWeight: +p.fontWeight || 700,
            color: String(p.color ?? '#000'),
            align: p.align || 'center',
            w,
            wrap: !!w && !!p.wrap,
            letterSpacing: p.letterSpacing !== undefined ? +p.letterSpacing : -0.01,
            spans: spansOf(l, p, lt, c, theme),
          },
          lm,
        ) as Op,
      );
      return;
    }
    if (l.type === 'composition') {
      // a nested composition: drawn at its own size, fitted into the layer's box, at its own time, inside the box
      const child = c.nested?.[String(l.props.composition)];
      const ct = child && depth < 8 ? nestedTime(p, lt, child) : null;
      if (p.shadow)
        ops.push(
          at(
            {
              k: 'box',
              ...base,
              radius: +p.radius || 0,
              strokeWidth: 0,
              shadow: true,
            },
            lm,
          ) as Op,
        );
      if (!child || ct === null) return;
      const box = mul(lm, mul(tr(base.x, base.y), mul(rot(base.rotate), mul(sc(base.scale), tr(-base.w / 2, -base.h / 2)))));
      const f = fitNested(p, base.w, base.h, child.meta.width, child.meta.height);
      const inner = mul(box, mul(tr(f.ox, f.oy), sc(f.sx, f.sy)));
      const clips: Shape[] = [{ rect: [0, 0, base.w, base.h], r: +p.radius || 0, m: box }];
      if (f.crop)
        clips.push({
          rect: [f.crop.x, f.crop.y, f.crop.x + f.crop.w, f.crop.y + f.crop.h],
          m: inner,
        });
      if (clip.clip)
        clips.push({
          rect: [clip.clip.x - clip.clip.w / 2, clip.clip.y - clip.clip.h / 2, clip.clip.x + clip.clip.w / 2, clip.clip.y + clip.clip.h / 2],
          r: clip.clip.r,
          m: lm,
        });
      ops.push({ k: 'push', m: inner, alpha: base.opacity, clips });
      paintComposition(child, ct, inner, out, theme, String(l.props.composition), depth + 1);
      ops.push({ k: 'pop' });
      return;
    }
    if (l.type === 'image' || l.type === 'video') {
      const src = String(p.src || '');
      const file = /^(data|blob|https?):/.test(src) ? null : `${mediaRoot}/${src.replace(/^\/+/, '')}`;
      if (file) {
        // a clip's frame: its in point, then the time since it starts on this layer, at its rate (runtime paintFootage)
        const fps = c.meta.fps;
        const t = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
        ops.push(
          at(
            {
              k: 'image',
              ...base,
              ...clip,
              src: file,
              fit: p.fit || 'cover',
              radius: +p.radius || 0,
              ...(l.type === 'video' ? { frame: Math.floor(t * fps + 1e-6), fps } : {}),
            },
            lm,
          ) as Op,
        );
        return;
      }
    }
    if (l.type === 'code') {
      // a code layer: the page still runs its script; the host hands its canvases over as the picture `code:<id>`,
      // drawn here at the layer's place in the stack (time, seed and params as the runtime sends them to the frame)
      const fps = c.meta.fps;
      const ms = (Math.round(Math.max(0, lt - (Number(p.start) || 0)) * fps) * 1000) / fps;
      const code = { layer: l.id, html: String(p.html ?? ''), ms, seed: Number(p.seed) || 1, drive: p.drive, params: params(p) };
      ops.push(at({ k: 'image', ...base, ...clip, src: `code:${l.id}`, fit: 'fill', radius: +p.radius || 0, code }, lm) as Op);
      return;
    }
    if (l.type === 'component' && natives.has(String(p.tag))) {
      // a component drawn natively: its props as renderAt gets them (defaults, attrs, attr:* keyframes, tokens resolved)
      const native = natives.get(String(p.tag))!;
      const typed = (k: string, v: any) => {
        if (typeof v === 'string' && v.startsWith('{')) v = resolve(v, c.tokens, theme) ?? v;
        return native.types[k] === 'number' ? (typeof v === 'number' ? v : Number(v)) : v;
      };
      // defaults and attrs typed once a layer (and theme); only its attr:* props are read each frame
      const attrs = (p.attrs ?? l.props.attrs ?? native.defaults) as object;
      let fixed = nativeFixed.get(attrs);
      if (!fixed || fixed.native !== native || fixed.theme !== theme || fixed.tokens !== c.tokens) {
        const all: Record<string, any> = { ...native.defaults, ...attrs };
        for (const k in all) all[k] = typed(k, all[k]);
        nativeFixed.set(attrs, (fixed = { native, theme, tokens: c.tokens, props: all }));
      }
      let keys = attrKeys.get(l);
      if (!keys) attrKeys.set(l, (keys = Object.keys(p).filter((k) => k.startsWith('attr:'))));
      const props: Record<string, any> = { ...fixed.props };
      for (const k of keys) props[k.slice(5)] = typed(k.slice(5), p[k]);
      const env: Env = {
        lt,
        role: (n) => String(resolve(`{md.sys.color.${n}}`, c.tokens, theme) ?? 'transparent'),
        keyed: (segs, base) =>
          keyedAt(
            segs.map((s) => ({ ...s, at: secs(s.at, c.meta.fps) })),
            base as Value,
            lt,
            c.tokens,
            theme,
          ),
      };
      for (const op of native.paint(props, base, env)) ops.push(at({ ...op, ...clip }, lm) as Op);
      return;
    }
    out.skipped.push({ id: l.id, type: l.type, ...(name ? { in: name } : {}) });
  };
  const root = live.find((l) => l.group.parent === null);
  if (root) paintGroup(root, m);
}

/** A line in depth (a shape with points): its pieces, each projected, as thick as its distance draws it, at its own depth. */
function linePiecesOf(p: Record<string, any>, line: number[][], cam: Cam, W: number, H: number): { z: number; op: Op }[] {
  const k = Number(p.scale ?? 1),
    o = [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0];
  const pieces = linePieces(
    line.map((q) => q.map((v, j) => o[j]! + v * k)),
    p.draw === undefined ? 1 : Number(p.draw),
    Number(p.drawStart) || 0,
  );
  const out: { z: number; op: Op }[] = [];
  pieces.forEach((piece, i) => {
    const qs = piece?.map((q) => project(q[0]!, q[1]!, q[2]!, cam, W, H)) ?? [];
    if (!qs.length) return;
    const d = qs.reduce((a, q) => a + q.d, 0) / qs.length;
    const seen = Math.min(...qs.map((q) => nearFade(q.d, cam.lens)));
    if (seen <= 0) return;
    const s = (cam.lens / d) * cam.zoom;
    out.push({
      z: Number(depthIndex(d)),
      op: {
        k: 'path',
        id: `${p.id ?? 'line'}#${i}`,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        rotate: 0,
        scale: 1,
        opacity: clamp(Number(p.opacity ?? 1)) * seen,
        d: 'M' + qs.map((q) => `${q.sx.toFixed(1)} ${q.sy.toFixed(1)}`).join(' L'),
        stroke: p.stroke || '#000',
        strokeWidth: (Number(p.strokeWidth ?? 8) || 0) * k * s,
      },
    });
  });
  return out;
}

/** Components drawn natively, by tag: their defaults and prop types from schema.json, and ops for one element. */
/** What a native component sees of where it is drawn: its local time, the theme's colour roles, and its own keyframes. */
type Env = { lt: number; role: (name: string) => string; keyed: (segs: Segment[], base: unknown) => unknown };
type Native = {
  defaults: Record<string, unknown>;
  types: Record<string, string>;
  paint: (p: Record<string, any>, base: Record<string, any>, env: Env) => Record<string, any>[];
};
export const natives = new Map<string, Native>();
/** Point tables made since the last frame went out: frameAt hands them to the painter with that frame. */
/** The project's folder, which a picture's or clip's src ("/media/x.webp") is under. */
let mediaRoot = '.';
let pendingDefs: Record<string, number[]> | undefined;

/** What a frame needs of the files around it: whether a file is there (a LUT under the project or linked). */
export const io = { exists: (_f: string) => true };
/** Where the project's files are (a picture's or clip's src "/media/x.webp" is under it). */
export function setMediaRoot(dir: string) {
  mediaRoot = dir;
}

/** The sources the natives are made of: MOGA's own components (component.json and frame.js each), their kit, the
 * Lucide icons, the type scale (runtime/m3e.css), and m3e-shape's point tables and schema when the project has it. */
export type NativeSource = {
  components: { tag: string; spec: any; frame?: (t: number, p: any, kit: any) => Record<string, unknown> }[];
  kit: any;
  icons: Record<string, any>;
  css: string;
  shapePoints: (name: string) => [number, number][];
  shapeSchema?: any;
};

/** Loads the native adapters for the components a project has, from the files on disk (m3e-shape: its own shapes.ts
 * makes the path). */
export async function loadNatives(dir: string) {
  const { existsSync, readdirSync, readFileSync, realpathSync } = await import('node:fs');
  io.exists = existsSync;
  mediaRoot = realpathSync(dir);
  const root = `${HERE}../components`;
  const components: NativeSource['components'] = [];
  for (const tag of existsSync(root) ? readdirSync(root) : []) {
    const file = `${root}/${tag}/component.json`;
    if (!existsSync(file)) continue;
    const spec = JSON.parse(readFileSync(file, 'utf8'));
    components.push({ tag, spec, frame: spec.script ? (await import(`${root}/${tag}/${spec.script}`)).frame : undefined });
  }
  const shape = `${dir}/components/m3e-shape`;
  registerNatives({
    components,
    kit: await import(`${root}/kit.js`),
    icons: (await import(`${HERE}../../../examples/sample/components/m3e-shape/icons.ts`)).ICONS,
    css: readFileSync(`${HERE}../../../runtime/m3e.css`, 'utf8'),
    // the M3 Expressive shapes' point tables (built in, for now the sample project's own)
    shapePoints: (await import(`${HERE}../../../examples/sample/components/m3e-shape/shapes.ts`)).shapePoints,
    shapeSchema: existsSync(`${shape}/shapes.ts`) ? JSON.parse(readFileSync(`${shape}/schema.json`, 'utf8')) : undefined,
  });
}

/** Registers the natives made of `src`. */
export function registerNatives(src: NativeSource) {
  // each shape's points go to the painter once (a frame's defs), and an element sends only its morph between two
  const sent = new Set<string>();
  const def = (name: string) => {
    if (sent.has(name)) return;
    sent.add(name);
    (pendingDefs ??= {})[`m3e:${name}`] = src.shapePoints(name).flat();
  };
  loadComponents(def, src);
  const schema = src.shapeSchema;
  if (!schema) return;
  const defaults: Record<string, unknown> = {},
    types: Record<string, string> = {};
  for (const [k, v] of Object.entries<any>(schema.properties ?? {})) {
    if (v.default !== undefined) defaults[k] = v.default;
    if (v.type) types[k] = v.type;
  }
  natives.set('m3e-shape', {
    defaults,
    types,
    paint: (p, base) => {
      // the face is width × height, centred in the element's box; an outline sits inside it (inset half the stroke)
      const sw = Math.max(0, Number(p.strokeWidth) || 0),
        inset = Math.min(sw / 2, Math.min(p.width, p.height) / 2);
      const w = p.width - inset * 2,
        h = p.height - inset * 2;
      const draw = Math.max(0, Math.min(1, p.draw ?? 1));
      return [
        {
          k: 'path',
          ...base,
          w,
          h,
          d: '',
          morph:
            (def(p.from),
            def(p.to),
            {
              from: `m3e:${p.from}`,
              to: `m3e:${p.to}`,
              k: +p.morph || 0,
              rotation: +p.rotation || 0,
              stretch: p.stretch,
            }),
          fill: p.color,
          fillOpacity: Math.max(0, Math.min(1, p.fillOpacity ?? 1)),
          stroke: sw ? p.strokeColor || p.color : undefined,
          strokeWidth: sw,
          draw: sw && draw < 1 ? draw : undefined,
        },
      ];
    },
  });
}

const HERE = new URL('.', import.meta.url).pathname;

/**
 * The components in MOGA's own format (bench/native-render/components/<tag>/: component.json, a template of
 * primitives with "$name" bindings, and frame.js, a pure function of time and props run with kit.js), registered as
 * natives that expand into the painter's ops.
 */
function loadComponents(def: (name: string) => void, src: NativeSource) {
  const { kit, icons: ICONS } = src;
  const roles = typescale(src.css);
  for (const { tag, spec, frame } of src.components) {
    const defaults: Record<string, unknown> = {},
      types: Record<string, string> = {};
    for (const [k, v] of Object.entries<any>(spec.props ?? {})) {
      if (v.default !== undefined) defaults[k] = v.default;
      if (v.type) types[k] = v.type === 'color' || v.type === 'icon' ? 'string' : v.type;
    }
    natives.set(tag, {
      defaults,
      types,
      paint: (p, base, env) => {
        const vars = { ...p, ...(frame ? frame(env.lt, p, { ...kit, role: env.role }) : {}) };
        type Scope = Record<string, any>;
        const bind = (v: any, sc: Scope): any =>
          typeof v === 'string' && v.startsWith('$')
            ? sc[v.slice(1)]
            : typeof v === 'string' && v.startsWith('{md.sys.color.')
              ? env.role(v.replace(/^\{md\.sys\.color\.|\}$/g, ''))
              : Array.isArray(v)
                ? v.map((x) => bind(x, sc))
                : v && typeof v === 'object'
                  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x, sc)]))
                  : v;
        // an element with "each": "$list" stands for one copy per item, the item's fields (and its index) in scope;
        // one with "if": "$name" is there only while that is truthy
        const expand = (els: any[], sc: Scope): [any, Scope][] =>
          els.flatMap((e): [any, Scope][] => {
            if (e.each === undefined) return e.if === undefined || bind(e.if, sc) ? [[e, sc]] : [];
            const list = bind(e.each, sc);
            return (Array.isArray(list) ? list : []).map((item, index) => [
              { ...e, id: `${e.id}${index}` },
              { ...sc, ...(item && typeof item === 'object' ? item : { item }), index },
            ]);
          });
        const prim = (e: any, at: Record<string, any>, inStack = false, sc: Scope = vars): Record<string, any> | null => {
          const q = bind(e.props ?? {}, sc);
          // the template's own keyframes, as a composition writes them on a layer, in the component's local time
          if (Array.isArray(e.anim)) {
            const byProp: Record<string, Segment[]> = {};
            for (const seg of bind(e.anim, sc)) (byProp[seg.prop] ??= []).push(seg);
            for (const [k, segs] of Object.entries(byProp)) q[k] = env.keyed(segs, q[k]);
          }
          const pos = {
            id: `${base.id}/${e.id}`,
            x: at.x + (+q.x || 0),
            y: at.y + (+q.y || 0),
            rotate: at.rotate + (+q.rotate || 0),
            scale: at.scale * (q.scale ?? 1),
            opacity: at.opacity * (q.opacity ?? 1),
            // in a stack: out of its run, x / y its top-left from the stack's (CSS position: absolute)
            float: q.float ? true : undefined,
          };
          // a stack's child keeps its place in the run while it is unseen
          if (pos.opacity <= 0.001 && !inStack) return null;
          if (e.type === 'shape') {
            const w = +q.w || 0,
              h = +q.h || 0;
            if (q.morph) {
              def(q.morph.from);
              def(q.morph.to);
              return {
                k: 'path',
                ...pos,
                w,
                h,
                d: '',
                morph: { from: `m3e:${q.morph.from}`, to: `m3e:${q.morph.to}`, k: +q.morph.k || 0, rotation: +q.morph.rotation || 0 },
                fill: q.fill,
                strokeWidth: 0,
              };
            }
            const d = kindPath(q, w, h) ?? q.d;
            return d
              ? { k: 'path', ...pos, w, h, d, fill: q.fill, stroke: q.stroke, strokeWidth: +q.strokeWidth || 0 }
              : { k: 'box', ...pos, w, h, radius: +q.radius || 0, fill: q.fill, stroke: q.stroke, strokeWidth: +q.strokeWidth || 0, shadow: false };
          }
          if (e.type === 'icon') {
            const nodes = ICONS[q.name];
            if (!nodes) return null;
            const size = +q.size || 24;
            return {
              k: 'path',
              ...pos,
              w: 24,
              h: 24,
              scale: pos.scale * (size / 24),
              d: iconPath(nodes),
              stroke: q.color,
              strokeWidth: q.strokeWidth ?? (size >= 32 ? 2.25 : 2),
              box: [size, size],
              slot: q.slot === undefined ? undefined : Math.max(0, +q.slot || 0),
            };
          }
          if (e.type === 'text') {
            const r = roles[q.role] ?? { size: 14, weight: 500, tracking: 0, line: 0 };
            const size = +q.fontSize || r.size;
            return {
              k: 'text',
              ...pos,
              family: ['Google Sans Flex Variable', 'Noto Sans SC'],
              fontSize: size,
              fontWeight: +q.fontWeight || r.weight,
              color: q.color,
              align: 'center',
              w: 0,
              wrap: false,
              letterSpacing: r.tracking / size,
              lineHeight: r.line ? r.line / size : undefined,
              spans: [{ t: String(q.text ?? '') }],
            };
          }
          if (e.type === 'row' || e.type === 'column') {
            const kids = expand(e.elements ?? [], sc)
              .map(([k, v]) => prim(k, { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 }, true, v))
              .filter(Boolean);
            // padding: n, [across, along] or [across, start, end]
            const pad = Array.isArray(q.padding) ? q.padding : [+q.padding || 0, +q.padding || 0];
            return {
              k: 'stack',
              ...pos,
              dir: e.type,
              w: +q.w || 0,
              h: +q.h || 0,
              pad: [+pad[0] || 0, +pad[1] || 0, +(pad[2] ?? pad[1]) || 0],
              gap: +q.gap || 0,
              radius: Array.isArray(q.radius) ? 0 : +q.radius || 0,
              fill: q.fill,
              stroke: q.stroke,
              strokeWidth: +q.strokeWidth || 0,
              shadows: Array.isArray(q.shadows) ? q.shadows : undefined,
              radii: Array.isArray(q.radius) ? q.radius.map((r: unknown) => +(r as number) || 0) : undefined,
              justify: q.justify,
              align: q.align,
              grow: q.grow,
              children: kids,
            };
          }
          return null;
        };
        return expand(spec.elements ?? [], vars)
          .map(([e, sc]) => prim(e, base, false, sc))
          .filter(Boolean) as Record<string, any>[];
      },
    });
  }
}

/** The type scale's roles (m3e.css --md-sys-typescale-<role>-size / -weight / -tracking), in px. */
function typescale(css: string) {
  const out: Record<string, { size: number; weight: number; tracking: number; line: number }> = {};
  for (const m of css.matchAll(/--md-sys-typescale-([a-z-]+?)-(size|weight|tracking|line-height):\s*([-\d.]+)/g)) {
    const r = (out[m[1]!] ??= { size: 14, weight: 400, tracking: 0, line: 0 });
    r[m[2] === 'line-height' ? 'line' : (m[2] as 'size' | 'weight' | 'tracking')] = +m[3]!;
  }
  return out;
}

/** A Lucide icon's elements (24 × 24) as one SVG path. */
/**
 * A path's first moveto is absolute even when written "m" (joined after another node's path it would be relative to that
 * one's end); the pairs that follow it stay relative linetos.
 */
function absStart(d: string) {
  const m = /^\s*m\s*(-?[\d.]+)[\s,]*(-?[\d.]+)[\s,]*/.exec(d);
  if (!m) return d;
  const rest = d.slice(m[0].length);
  return `M${m[1]} ${m[2]}${/^[-\d.]/.test(rest) ? 'l' : ''}${rest}`;
}

function iconPath(nodes: [string, Record<string, string>][]) {
  const n = (v: string | undefined, d = 0) => (v === undefined ? d : +v);
  const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
    `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
  return nodes
    .map(([tag, a]) => {
      if (tag === 'path') return absStart(a.d!);
      if (tag === 'circle') return ellipse(n(a.cx), n(a.cy), n(a.r), n(a.r));
      if (tag === 'ellipse') return ellipse(n(a.cx), n(a.cy), n(a.rx), n(a.ry));
      if (tag === 'line') return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;
      if (tag === 'polyline' || tag === 'polygon')
        return (
          'M' +
          a
            .points!.trim()
            .split(/[\s,]+/)
            .reduce((s: string, v, i) => s + (i % 2 ? ' ' : i ? 'L' : '') + v, '') +
          (tag === 'polygon' ? 'Z' : '')
        );
      if (tag === 'rect') {
        const [x, y, w, h] = [n(a.x), n(a.y), n(a.width), n(a.height)];
        const r = Math.min(n(a.rx, n(a.ry)), w / 2, h / 2);
        return r > 0
          ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
          : `M${x} ${y}h${w}v${h}h${-w}Z`;
      }
      return '';
    })
    .join('');
}

const nextOf = (c: Compiled, g: CompiledGroup) => {
  const parent = c.groups.find((x) => x.id === g.parent);
  const sibs = parent ? parent.children.filter((x) => x.group !== undefined).map((x) => x.group!) : [];
  const i = sibs.indexOf(g.id);
  return i >= 0 && i + 1 < sibs.length ? c.groups.find((x) => x.id === sibs[i + 1]) : undefined;
};

if (typeof process !== 'undefined' && import.meta.url === `file://${process.argv[1]}`) {
  const [dir, composition, from = '0', to = from] = process.argv.slice(2);
  await loadNatives(dir!);
  const { Project } = await import('../../../ops/project.ts');
  const c = new Project(dir!).compiled({ composition: composition! });
  for (let f = +from; f <= +to; f++) process.stdout.write(JSON.stringify(frameAt(c, f)) + '\n');
}
