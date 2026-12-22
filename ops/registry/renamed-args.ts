// The names an operation's input had before (docs/decisions/document-model.md#element-arguments), read as today's.
import type { In } from '../operation.ts';

/**
 * The input in the names every operation takes now: an element is named `element` (several, `elements`), whatever it is
 * (a layer, a nested composition). The old names, `layer`, `layers` and `scene`, are still read, so a caller or a
 * model that learnt them goes on working. Null when nothing was renamed.
 */
export function renamedArgs(i: In, schema?: { properties?: Record<string, any> }): In | null {
  const props = schema?.properties ?? {};
  const out: In = { ...i };
  let changed = false;
  // layer before scene: a layer was named with its scene, and the layer is what was meant
  for (const [old, now] of [
    ['layer', 'element'],
    ['scene', 'element'],
    ['layers', 'elements'],
  ] as const) {
    if (out[old] === undefined || old in props || !(now in props)) continue;
    out[now] ??= out[old];
    delete out[old];
    changed = true;
  }
  // a list of { layer, … } (set_props)
  if (props.elements?.items?.properties?.element && Array.isArray(out.elements))
    out.elements = out.elements.map((x: unknown) => {
      if (!x || typeof x !== 'object' || !('layer' in x) || 'element' in x) return x;
      changed = true;
      const { layer, ...rest } = x as { layer: unknown };
      return { element: layer, ...rest };
    });
  // a scope named after what it judged (mark_example), a kind of item (read_item)
  for (const key of ['scope', 'kind'])
    if ((out[key] === 'layer' || out[key] === 'scene') && props[key]?.enum?.includes('element') && !props[key].enum.includes(out[key])) {
      out[key] = 'element';
      changed = true;
    }
  return changed ? out : null;
}
