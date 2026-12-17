// The transform a TSX layer shows in its tab, as After Effects' Transform group (docs/decisions/camera.md, points 2, 5
// and 9; issue 1637): flat, a position x, y and one rotation; in depth (under a camera in its container, not `fixed`)
// it turns 3D: position x, y, z, a depth scale (scaleZ) and rotation X, Y and Z (rotateX, rotateY, rotate). A camera shows where it stands and
// looks and its lens, a null its place. Each value not written is shown at what the engine draws it with, so a person
// sees and drags every axis; writing one writes that attribute. Pure.
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';

/** Elements with no place of their own to show. */
const PLACELESS = new Set(['Audio', 'Note', 'Section', 'Marker', 'Grade', 'Layer']);

const FLAT = ['x', 'y', 'scale', 'rotate', 'opacity'];
const DEEP = ['x', 'y', 'z', 'scale', 'scaleZ', 'rotateX', 'rotateY', 'rotate', 'opacity'];
export const optics = new Set(['lens', 'focusDistance', 'aperture', 'zoom', 'shutter']);
const CAMERA = ['x', 'y', 'z', 'rotateX', 'rotateY', 'roll', 'lens', 'focusDistance', 'aperture', 'zoom', 'shutter'];
const NULL_FLAT = ['x', 'y', 'scale', 'rotate'];
const NULL_DEEP = ['x', 'y', 'z', 'scale', 'scaleZ', 'rotateX', 'rotateY', 'rotate'];
const ONE = new Set(['scale', 'scaleZ', 'opacity', 'zoom']);

/** The element's container in the tree (the element list it is in), or null. */
function siblingsOf(els: TsxEl[], el: TsxEl): TsxEl[] | null {
  if (els.includes(el)) return els;
  for (const e of els) {
    const found = siblingsOf(e.children, el);
    if (found) return found;
  }
  return null;
}

/** A lens as px: a number, or "50mm" on a 36 mm film across the composition's width. */
export function lensPx(src: string | undefined, width: number): number | null {
  if (src === undefined) return 0;
  const v = valueOf(src);
  if (v.kind === 'number') return v.n;
  const mm = v.kind === 'text' ? /^\s*([\d.]+)\s*mm\s*$/.exec(v.text) : null;
  return mm ? +((width * Number(mm[1])) / 36).toFixed(4) : null;
}

/** Whether a camera sees `el` as a plane in depth: a camera beside it, and it is not fixed. */
export function inDepth(tree: TsxTree | null | undefined, el: TsxEl): boolean {
  const beside = tree ? siblingsOf(tree.root, el) : null;
  if (!beside?.some((e) => e.tag === 'Camera')) return false;
  const fixed = el.attrs.fixed === undefined ? null : valueOf(el.attrs.fixed);
  return !(fixed?.kind === 'switch' && fixed.on);
}

/** The transform values `el` shows in its tab, in order, each with its source: as written, or the default drawn. */
export function transformOf(tree: TsxTree | null | undefined, el: TsxEl): [string, string][] {
  if (PLACELESS.has(el.tag)) return [];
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

export type Facing = 'manual' | 'target' | 'path';

/** A mode switch is a single set_tsx_attrs write. The previous target (including keys) is restored by undo. */
export function orientationEdit(element: string, mode: Facing, next: Facing, width: number, height: number) {
  const sets: { element: string; attr: string; value: string | null }[] = [];
  if (next === mode) return sets;
  if (mode !== 'manual') sets.push({ element, attr: mode === 'path' ? 'orient' : 'target', value: null });
  if (next === 'path') sets.push({ element, attr: 'orient', value: '"path"' });
  if (next === 'target') sets.push({ element, attr: 'target', value: '{[' + [width / 2, height / 2, 0].join(', ') + ']}' });
  return sets;
}
