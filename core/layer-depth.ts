import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';
import type { CameraPlan } from './parent-space.ts';
import type { ElementParams } from './params.ts';

const excluded = new Set(['Camera', 'Null', 'Audio', 'Note', 'Section', 'Marker', 'Grade', 'Composition']);
const axes = ['z', 'originZ', 'rotateX', 'rotateY', 'scaleZ'];
export const canSwitchDepth = (el: TsxEl) => !excluded.has(el.tag);
function flag(el: TsxEl, attr: string) {
  const v = valueOf(el.attrs[attr] ?? '');
  return v.kind === 'switch' ? v.on : undefined;
}

function siblingsOf(els: TsxEl[], el: TsxEl): TsxEl[] | null {
  if (els.includes(el)) return els;
  for (const e of els) {
    const found = siblingsOf(e.children, el);
    if (found) return found;
  }
  return null;
}

/** The explicit switch owns the mode. Legacy siblings keep the old camera and fixed rule. */
export function inDepth(tree: TsxTree | null | undefined, el: TsxEl, beside = tree ? siblingsOf(tree.root, el) : null): boolean {
  const explicit = canSwitchDepth(el) ? flag(el, 'threeD') : undefined;
  if (explicit !== undefined) return explicit;
  return !!beside?.some((x) => x.tag === 'Camera') && !flag(el, 'fixed');
}

export function visibleTransform(tree: TsxTree | null | undefined, el: TsxEl, attr: string) {
  if (!canSwitchDepth(el)) return true;
  if (attr === 'threeD' || attr === 'fixed') return false;
  // A legacy group has its own local perspective, independent of its container.
  return (
    !axes.includes(attr) ||
    ((el.tag === 'Group' || el.tag === 'Layer') && el.attrs.threeD === undefined && !['z', 'scaleZ'].includes(attr)) ||
    inDepth(tree, el)
  );
}

/** Describe the selected layer, never invent a Camera layer or fill a gap in camera_rig. */
export function depthInfo(tree: TsxTree, el: TsxEl, plan?: CameraPlan): NonNullable<ElementParams['depth']> {
  const on = inDepth(tree, el);
  const explicit = flag(el, 'threeD');
  const camera = plan?.cameras.find((c) => c.id === plan.active);
  const projection = !on ? 'flat' : camera ? (camera.local.lens > 0 ? 'camera' : 'flat-camera') : explicit ? 'default-50mm' : 'gap';
  const local = (el.tag === 'Group' || el.tag === 'Layer') && explicit === undefined;
  const inactive = axes.filter(
    (k) => el.attrs[k] !== undefined && (!local || k === 'z' || k === 'scaleZ') && (!on || projection === 'gap' || projection === 'flat-camera'),
  );
  return {
    mode: on ? '3d' : '2d',
    projection,
    ...(on && camera ? { camera: camera.id } : {}),
    ...(inactive.length
      ? {
          inactive,
          reason: !on ? (explicit === false ? 'threeD=false' : flag(el, 'fixed') ? 'fixed' : 'no-camera') : projection,
          enable: projection === 'flat-camera' ? 'Set a positive Camera lens' : 'Set threeD={true}',
        }
      : {}),
  };
}
