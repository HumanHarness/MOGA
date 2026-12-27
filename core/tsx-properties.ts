// The transform a TSX layer shows in its tab, as After Effects' Transform group (docs/decisions/camera.md, points 2, 5
// and 9; issue 1637): flat, a position x, y and one rotation; in depth (explicitly enabled or inherited from the camera)
// it turns 3D: position x, y, z, a depth scale (scaleZ) and rotation X, Y and Z (rotateX, rotateY, rotate). A camera shows where it stands and
// looks and its lens, a null its place. Each value not written is shown at what the engine draws it with, so a person
// sees and drags every axis; writing one writes that attribute. Pure.
import { instanceAttrs, lensPx, layerLogAttrs, layerCstAttrs } from './tsx-inputs.ts';
import { isEffect } from './node-edits.ts';
import { inPicture } from './tsx-attr.ts';
import { inDepth } from './layer-depth.ts';
import { pageValuesOf } from './page-values.ts';
import { textSource } from './tsx-values.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';

/** Elements with no place of their own to show. */
const PLACELESS = new Set(['Audio', 'Note', 'Section', 'Marker', 'Track', 'Composition', 'Draw', 'Output']);

const FLAT = ['x', 'y', 'scale', 'rotate', 'opacity'];
const DEEP = ['x', 'y', 'z', 'originZ', 'scale', 'scaleZ', 'rotateX', 'rotateY', 'rotate', 'opacity'];
const CAMERA = ['x', 'y', 'z', 'rotateX', 'rotateY', 'roll', 'lens', 'focusDistance', 'aperture', 'zoom', 'shutter'];
const NULL_FLAT = ['x', 'y', 'scale', 'rotate'];
const NULL_DEEP = ['x', 'y', 'z', 'scale', 'scaleZ', 'rotateX', 'rotateY', 'rotate'];
const ONE = new Set(['scale', 'scaleZ', 'opacity', 'zoom']);

/** The transform values `el` shows in its tab, in order, each with its source: as written, or the default drawn. */
export function transformOf(tree: TsxTree | null | undefined, el: TsxEl): [string, string][] {
  if (PLACELESS.has(el.tag)) return [];
  if (el.tag === 'Grade' || el.tag === 'Adjustment' || isEffect(el) || (tree && inPicture(tree, el))) return [['opacity', el.attrs.opacity ?? '{1}']];
  const deep = el.tag === 'Camera' || inDepth(tree, el);
  const names = el.tag === 'Camera' ? CAMERA : el.tag === 'Null' ? (deep ? NULL_DEEP : NULL_FLAT) : deep ? DEEP : FLAT;
  const width = Number(tree?.root[0]?.attrs.width?.replace(/^\{(.*)\}$/s, '$1') ?? 1920) || 1920;
  // a camera's eye is `lens` in front of the plane drawn at life size, and in focus there
  const lens = el.tag === 'Camera' ? lensPx(el.attrs.lens, width) : null;
  const out: [string, string][] = [];
  for (const name of names) {
    // `position` writes x and y (and z) together: those are shown as it writes them, not again apart
    if (el.attrs.position !== undefined && (name === 'x' || name === 'y' || name === 'z')) continue;
    const written = el.attrs[name];
    if (written !== undefined) out.push([name, written]);
    else if ((name === 'z' || name === 'focusDistance') && el.tag === 'Camera') {
      if (lens !== null) out.push([name, `{${lens}}`]);
    } else out.push([name, ONE.has(name) ? '{1}' : '{0}']);
  }
  if (el.attrs.position !== undefined) out.unshift(['position', el.attrs.position]);
  return out;
}

/** Sources for both property panels and the first keyframe. Keep written values in file order, then add only missing defaults. */
export function attributes(n: TsxEl, tree?: TsxTree) {
  const attrs = { ...instanceAttrs(n, tree), ...layerLogAttrs(n), ...layerCstAttrs(n) };
  for (const [name, src] of transformOf(tree, n)) attrs[name] ??= src;
  if (attrs.scale !== undefined) {
    attrs.scaleX ??= '{1}';
    attrs.scaleY ??= '{1}';
  }
  if (n.tag === 'Image' || n.tag === 'Video') attrs.fit ??= '"cover"';
  if (n.tag === 'Text') {
    attrs.size ??= '{48}';
    attrs.color ??= '"#000"';
  }
  if (n.tag === 'Grade' || n.tag === 'Adjustment') {
    for (const name of ['exposure', 'contrast', 'temperature', 'tint', 'inputBlack', 'outputBlack', 'blur']) attrs[name] ??= '{0}';
    for (const name of ['saturation', 'inputWhite', 'outputWhite', 'gamma']) attrs[name] ??= '{1}';
  }
  if (n.tag === 'Layer' && attrs.time === undefined) attrs.speed ??= '{1}';
  if (n.tag === 'Audio' || n.tag === 'Video') {
    attrs.volume ??= '{1}';
    if (attrs.time === undefined) attrs.speed ??= '{1}';
    if (attrs.time !== undefined || attrs.speed !== '{1}') attrs.pitch ??= '"keep"';
  }
  for (const [name, d] of Object.entries(pageValuesOf(tree, n) ?? {}))
    if (d.default !== undefined) attrs[name] ??= typeof d.default === 'number' ? `{${d.default}}` : textSource(d.default);
  return attrs;
}
