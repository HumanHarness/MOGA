// A composition at one frame as the GPU engine draws it (engine/format/src/scene.rs): a flat list of boxes, paths, texts and
// pushes in paint order, every value already sampled. Time, keyframes, springs, tokens and the theme stay here, in the
// same core the stage paints from (compile, groupsAt, layerProps, cameraProps), so the engine and the DOM stage read one
// document the same way and differ only in how pixels are made.
//
// A prototype: what it does not draw yet it names in `unsupported` (an element id and why) instead of guessing, so a
// comparison with the stage says what was left out.
import { groupsAt, layerLive, layerProps, resolve } from '../core/core.ts';
import { camOf, cameraProps, hiddenByProps, NO_CAM, project, nearFade, type Cam } from '../core/depth.ts';
import { groundOf } from '../core/ground.ts';
import { drawsPath, pathOf } from '../core/shapes.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from '../core/types.ts';

export type Place = {
  x: number;
  y: number;
  rotate: number;
  scale: number;
  anchorX?: number;
  anchorY?: number;
  opacity: number;
};
export type Item =
  | {
      kind: 'box';
      id: string;
      place: Place;
      w: number;
      h: number;
      radius: number;
      fill?: string;
      stroke?: string;
      strokeWidth: number;
    }
  | {
      kind: 'path';
      id: string;
      place: Place;
      w: number;
      h: number;
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth: number;
    }
  | {
      kind: 'shape';
      id: string;
      place: Place;
      w: number;
      h: number;
      from: string;
      to: string;
      morph: number;
      rotation: number;
      ends: boolean;
      fill?: string;
      stroke?: string;
      strokeWidth: number;
    }
  | {
      kind: 'text';
      id: string;
      place: Place;
      text: string;
      family: string;
      size: number;
      weight: number;
      color: string;
      align: string;
      w?: number;
      wrap: boolean;
      letterSpacing?: number;
    }
  | {
      kind: 'image' | 'video';
      id: string;
      place: Place;
      w: number;
      h: number;
      /** a project file, relative to the project's folder (moga-gpu --media <project>), or an absolute path */
      src: string;
      /** a video's still at fps, as runtime/preview-clips.ts paint works it out */
      still?: number;
      fps?: number;
      fit?: string;
      radius: number;
      fill?: string;
      stroke?: string;
      strokeWidth: number;
    }
  | {
      kind: 'push';
      matrix: [number, number, number, number, number, number];
      opacity?: number;
      clip?: [number, number];
      /** the clip's corner radii: top left, top right, bottom right, bottom left */
      corners?: [number, number, number, number];
    }
  | { kind: 'pop' };
export type Frame = {
  n: number;
  width: number;
  height: number;
  ground?: string;
  items: Item[];
  unsupported: { id: string; why: string }[];
};

/** Font families by the stage's font names, as the stage writes them (runtime/stage.html #stage, runtime/stage-load.ts
 * FONTS): the engine is given the faces the stage bundles (engine/fonts.ts) and finds the rest among the device's own
 * fonts, as a browser does. A name that is not one of these is a family on the device (meta.fonts or one installed). */
export const FAMILIES: Record<string, string> = {
  sans: "Roboto, 'Noto Sans SC', 'Noto Color Emoji', sans-serif",
  serif: "'Noto Serif', 'Noto Sans SC', 'Noto Color Emoji', serif",
  mono: "'JetBrains Mono', 'Noto Sans SC', 'Noto Color Emoji', monospace",
  flex: "'Google Sans Flex Variable', 'Noto Sans SC', 'Noto Color Emoji', sans-serif",
};
export const familyOf = (font: string): string => FAMILIES[font] ?? `"${font.replace(/"/g, '')}", 'Noto Sans SC', 'Noto Color Emoji', sans-serif`;

/** The display list of composition `c` at frame `n`. */
export function displayList(c: Compiled, n: number, theme: string = c.meta.theme || 'light', lang?: string): Frame {
  const W = c.meta.width,
    H = c.meta.height;
  const t = n / c.meta.fps;
  const out: Frame = { n, width: W, height: H, ...(lang ? { lang } : {}), items: [], unsupported: [] };
  const top = c.groups.find((g) => g.parent === null)!;
  const ground = resolve(groundOf(c.meta.background), c.tokens, theme);
  if (typeof ground === 'string' && ground !== 'transparent') out.ground = ground;
  const live = new Map(groupsAt(c, t).map((x) => [x.group.id, x]));
  const byId = new Map(c.groups.map((g) => [g.id, g]));

  const paintGroup = (g: CompiledGroup) => {
    const at = live.get(g.id);
    if (!at) return;
    if (at.inType || at.outType)
      out.unsupported.push({
        id: g.id,
        why: `transition ${at.inType ?? at.outType}`,
      });
    if (g.transform) out.unsupported.push({ id: g.id, why: 'group placement' });
    if (g.background && g.parent !== null) out.unsupported.push({ id: g.id, why: 'group ground' });
    const cam = g.camera ? camOf(cameraProps(g.camera, at.lt, t, c, theme)) : null;
    const flat = cam && !cam.lens;
    // the stage's flatCamera, as one matrix: T(W/2, H/2) · S(zoom) · R(−roll) · T(−x, −y)
    if (flat) out.items.push({ kind: 'push', matrix: flatCameraMatrix(cam, W, H) });
    if (cam?.aperture) out.unsupported.push({ id: g.id, why: 'depth of field' });
    const layers = new Map(g.layers.map((l) => [l.id, l]));
    // CSS stacking: an element with z is ordered by it (z-index), the rest keep document order
    const order = g.children
      .map((ch, i) => ({
        ch,
        i,
        z: ch.layer ? zOf(layers.get(ch.layer), t, c, theme) : 0,
      }))
      .sort((a, b) => a.z - b.z || a.i - b.i);
    for (const { ch } of order) {
      if (ch.group) {
        const sub = byId.get(ch.group);
        if (sub) paintGroup(sub);
        continue;
      }
      const l = ch.layer ? layers.get(ch.layer) : undefined;
      if (l) paintLayer(l, g, cam && cam.lens ? cam : null);
    }
    if (flat) out.items.push({ kind: 'pop' });
  };

  const paintLayer = (l: CompiledLayer, g: CompiledGroup, lens: Cam | null) => {
    if (!layerLive(l, g, t)) return;
    const lt = t - l.start;
    const p = layerProps(l, lt, c, theme);
    if (hiddenByProps(p)) return;
    const why = unsupportedProps(l, p);
    if (why) out.unsupported.push({ id: l.id, why });
    const w = Number(p.w) || 0,
      h = Number(p.h) || 0;
    // an idle element bobs, as the stage's paintLayer bobs it
    const bob = l.idle ? Math.sin(lt * Math.PI * 2 * 0.3 + l.id.length) * 6 : 0;
    let place: Place = {
      x: Number(p.x) || 0,
      y: (Number(p.y) || 0) + bob,
      rotate: Number(p.rotate) || 0,
      scale: p.scale === undefined ? 1 : Number(p.scale),
      opacity: Math.max(0, Math.min(1, p.opacity === undefined ? 1 : Number(p.opacity))),
      ...(p.anchorX != null ? { anchorX: Number(p.anchorX) } : {}),
      ...(p.anchorY != null ? { anchorY: Number(p.anchorY) } : {}),
    };
    // a depth space places each element itself (runtime/depth.ts placeInDepth): where its z projects, scaled by distance
    if (lens && !l.fixed) {
      const q = project(place.x, place.y, Number(p.z) || 0, lens, W, H);
      const seen = nearFade(q.d, lens.lens);
      if (seen <= 0) return;
      place = {
        ...place,
        x: q.sx,
        y: q.sy,
        rotate: place.rotate - (lens.roll || 0),
        scale: place.scale * q.s,
        opacity: place.opacity * Math.min(1, seen),
      };
    }
    if (l.type === 'shape' || l.type === 'rect') {
      if (drawsPath(p)) {
        const d = pathOf(p, w, h);
        if (d)
          out.items.push({
            kind: 'path',
            id: l.id,
            place,
            w,
            h,
            d,
            fill: paint(p.fill),
            stroke: paint(p.stroke),
            strokeWidth: Number(p.strokeWidth ?? 8),
          });
      } else
        out.items.push({
          kind: 'box',
          id: l.id,
          place,
          w,
          h,
          radius: Number(p.radius) || 0,
          fill: paint(p.fill),
          stroke: paint(p.stroke),
          strokeWidth: Number(p.strokeWidth ?? 2),
        });
      return;
    }
    if (l.type === 'text') {
      if (l.typing || p.split || p.caret || p.typed !== undefined)
        out.unsupported.push({
          id: l.id,
          why: 'typing or split text (drawn whole)',
        });
      const font = String(p.font || 'sans');
      out.items.push({
        kind: 'text',
        id: l.id,
        place,
        text: String(p.text ?? ''),
        family: familyOf(font),
        size: Number(p.fontSize) || 16,
        weight: Number(p.fontWeight) || 700,
        color: String(p.color ?? '#000'),
        align: String(p.align || 'center'),
        ...(w ? { w } : {}),
        wrap: !!p.wrap,
        ...(p.letterSpacing !== undefined ? { letterSpacing: Number(p.letterSpacing) } : {}),
      });
      return;
    }
    if (l.type === 'component' && p.tag === 'm3e-shape') {
      const shape = m3eShape(p, w, h, (v) => resolve(v, c.tokens, theme));
      if (typeof shape === 'string') out.unsupported.push({ id: l.id, why: shape });
      else out.items.push({ kind: 'shape', id: l.id, place, ...shape });
      return;
    }
    if (l.type === 'image' || l.type === 'video') {
      const video = l.type === 'video';
      // as runtime/preview-clips.ts paint: the clip's own time, then the still at the film's rate
      const at = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
      out.items.push({
        kind: l.type,
        id: l.id,
        place,
        w,
        h,
        src: String(p.src ?? '').replace(/^\.?\//, ''),
        ...(video ? { still: Math.floor(at * c.meta.fps + 1e-6), fps: c.meta.fps, fit: String(p.fit || 'cover') } : {}),
        radius: Number(p.radius) || 0,
        fill: paint(p.fill),
        stroke: paint(p.stroke),
        strokeWidth: Number(p.strokeWidth ?? 2),
      });
      return;
    }
    out.unsupported.push({ id: l.id, why: `${l.type} element` });
  };

  paintGroup(top);
  return out;
}

/**
 * An <m3e-shape> (packages/m3e/m3e-shape) as the engine's own shape item: which shapes, how far morphed, turned,
 * filled at fillOpacity, stroked. Answers why not where the component draws more than a path (an icon, an
 * outline partly drawn).
 */
function m3eShape(
  p: Record<string, any>,
  w: number,
  h: number,
  token: (v: unknown) => unknown,
): Omit<Extract<Item, { kind: 'shape' }>, 'kind' | 'id' | 'place'> | string {
  const a: Record<string, any> = { ...(p.attrs as object) };
  for (const [k, v] of Object.entries(p)) if (k.startsWith('attr:')) a[k.slice(5)] = v;
  const sw = Math.max(0, Number(a.strokeWidth) || 0);
  if (a.icon) return 'm3e-shape icon';
  if (sw && Math.max(0, Math.min(1, a.draw ?? 1)) < 1) return 'draw (a path grown along its length)';
  const width = Number(a.width ?? w) || 0,
    height = Number(a.height ?? h) || 0;
  const colour = String(token(a.color) ?? a.color ?? '');
  const fillOpacity = Math.max(0, Math.min(1, a.fillOpacity ?? 1));
  const fill = fillOpacity > 0 ? withAlpha(colour, fillOpacity) : undefined;
  if (fill === null) return `m3e-shape colour ${colour}`;
  const stroke = sw ? String(token(a.strokeColor || a.color) ?? '') : undefined;
  // the engine morphs and places the outline itself (engine/src/shapes.rs), so no path is built here
  return {
    w: width,
    h: height,
    from: String(a.from || 'circle'),
    to: String(a.to || a.from || 'circle'),
    morph: Number(a.morph) || 0,
    rotation: Number(a.rotation) || 0,
    ends: a.stretch === 'ends',
    fill: paint(fill),
    stroke: paint(stroke),
    strokeWidth: sw,
  };
}

/** A CSS colour at `alpha` of its own opacity; null for one this cannot read (a variable, a mix). */
function withAlpha(c: string, alpha: number): string | null {
  if (alpha >= 1) return c;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(c)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((x) => x + x).join('') : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    const a0 = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
    return `rgba(${r}, ${g}, ${b}, ${+(a0 * alpha).toFixed(4)})`;
  }
  const rgb = /^rgba?\(([^)]*)\)$/i.exec(c)?.[1];
  if (rgb) {
    const [r, g, b, a0 = '1'] = rgb.split(/[\s,/]+/).filter(Boolean);
    return `rgba(${r}, ${g}, ${b}, ${+(Number(a0) * alpha).toFixed(4)})`;
  }
  return null;
}

const paint = (v: unknown): string | undefined => (typeof v === 'string' && v && v !== 'none' && v !== 'transparent' ? v : undefined);

function zOf(l: CompiledLayer | undefined, t: number, c: Compiled, theme: string): number {
  if (!l || (!l.anim.some((s) => s.prop === 'z') && l.props.z === undefined)) return 0;
  return Math.round((Number(layerProps(l, t - l.start, c, theme).z) || 0) * 100);
}

/** What the stage would draw for this element that the engine does not draw yet. */
function unsupportedProps(l: CompiledLayer, p: Record<string, any>): string | null {
  if (Number(p.blur) > 0.05) return 'blur';
  if (Number(p.tiltX) || Number(p.tiltY)) return 'tilt';
  if (p.clipW && p.clipH) return 'clip';
  if (p.shadow) return 'shadow';
  if (l.motionBlur) return 'motion blur';
  if (p.draw !== undefined || p.drawStart !== undefined) return 'draw (a path grown along its length)';
  if (p.points) return 'a line in depth';
  return null;
}

function flatCameraMatrix(cam: Cam = NO_CAM, W: number, H: number): [number, number, number, number, number, number] {
  const a = (-(cam.roll || 0) * Math.PI) / 180,
    z = cam.zoom,
    cos = Math.cos(a) * z,
    sin = Math.sin(a) * z;
  // T(W/2, H/2) · [z·R] · T(−x, −y)
  return [cos, sin, -sin, cos, W / 2 - (cos * cam.x - sin * cam.y), H / 2 - (sin * cam.x + cos * cam.y)];
}
