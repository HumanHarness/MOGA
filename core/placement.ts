import type { CompiledLayer, Layer, MotionPreset, MotionUse, Props, Segment } from './types.ts';

/** The flat composition element's transform in its parent. Local coordinates start at the top-left of its box. */
export const PLACEMENT_PROPS = ['anchorX', 'anchorY', 'x', 'y', 'scale', 'rotate', 'opacity'] as const;

export function groupBox(width: number, height: number) {
  return { x: width / 2, y: height / 2, w: width, h: height };
}

/** An absent coordinate follows half the current size. null means the stage measures that axis during layout. */
export function anchorValue(prop: 'anchorX' | 'anchorY', props: Record<string, unknown>): number | null {
  const anchor = props[prop];
  if (typeof anchor === 'number') return anchor;
  const size = props[prop === 'anchorX' ? 'w' : 'h'];
  return typeof size === 'number' && size > 0 ? size / 2 : null;
}

export function setRestingAnchors(props: Props, authored: Segment[], uses: MotionUse[], presets: Record<string, MotionPreset>) {
  // An authored anchor track can start from the default centre (including a relative stop).
  // An unkeyed axis stays implicit so it continues to follow animated or intrinsic dimensions.
  for (const prop of ['anchorX', 'anchorY'] as const) {
    if (props[prop] != null || (!authored.some((s) => s.prop === prop) && !uses.some((u) => presets[u.use]?.steps.some((s) => s.prop === prop)))) continue;
    const center = anchorValue(prop, props);
    if (center !== null) props[prop] = center;
  }
}

/** Compile only the authored placement of a flat inline composition, using the same compiler as an ordinary layer. */
export function compilePlacement(
  group: Layer,
  frame: { width: number; height: number },
  compileLayer: (element: Layer) => CompiledLayer,
): CompiledLayer | undefined {
  if (group.space === 'shared') return undefined;
  const supported = (prop: string) => PLACEMENT_PROPS.some((p) => p === prop);
  const props = Object.fromEntries(Object.entries(group.props ?? {}).filter(([p]) => supported(p)));
  const authored = group.anim?.filter((s) => supported(s.prop));
  if (!Object.keys(props).length && !authored?.length && !group.motion?.length) return undefined;
  const transform = compileLayer({
    id: group.id,
    name: group.name,
    type: 'composition',
    props: { ...groupBox(frame.width, frame.height), ...props },
    anim: authored,
    motion: group.motion,
  });
  transform.anim = transform.anim.filter((s) => supported(s.prop));
  return Object.keys(props).length || transform.anim.length ? transform : undefined;
}

/** A flat composition's sampled placement for frame keys and version comparison. Identity contributes no change. */
export function placementKey(p: Record<string, unknown>, width: number, height: number): readonly unknown[] {
  const ax = p.anchorX ?? width / 2;
  const ay = p.anchorY ?? height / 2;
  if (p.x === ax && p.y === ay && p.rotate === 0 && p.scale === 1 && p.opacity === 1) return [];
  return [p.x, p.y, ax, ay, p.rotate, p.scale, p.opacity];
}
