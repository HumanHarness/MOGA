export { inDepth } from '../../core/layer-depth.ts';
export { lensPx } from '../../core/tsx-inputs.ts';
export { transformOf } from '../../core/tsx-properties.ts';
export const optics = new Set(['lens', 'focusDistance', 'focusOn', 'aperture', 'zoom', 'shutter']);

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
