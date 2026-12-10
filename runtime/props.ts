// An element's props as the stage draws them: its own at a time, with any value tuned in the Studio and not yet written
// in their place (the host's tune, protocol.ts Stage.tune; renders never tune), and a code element's params.
import { layerProps, resolve } from '../core/core.ts';
import type { Compiled, CompiledLayer } from '../core/types.ts';

/** Values tuned and not yet written: element id → prop → value, drawn over the document's own at every time until
 * the host takes them back. */
let tuned: Record<string, Record<string, unknown>> = {};
export function tune(over: Record<string, Record<string, unknown>> | null) {
  tuned = over ?? {};
}
export const hasTune = (id: string) => Object.hasOwn(tuned, id);

/** With CSS's centre origin, shift local coordinates by (centre − anchor) before scaling and turning.
 * Percentages use the actual painted box, including the intrinsic size of a line of text. */
export function anchorOffset(p: Record<string, unknown>): string {
  if (p.anchorX == null && p.anchorY == null) return '';
  const offset = (v: unknown) => (v == null ? '0px' : `calc(50% - ${Number(v)}px)`);
  return ` translate(${offset(p.anchorX)},${offset(p.anchorY)})`;
}

/** The adjustment elements the Studio's solo or hide leaves out: they grade nothing (window.MOGA.ungrade). */
let off: ((id: string) => boolean) | null = null;
export function ungrade(f: ((id: string) => boolean) | null) {
  off = f;
}
export const ungraded = (id: string) => !!off?.(id);

/** An element's props at lt (seconds from its start) in composition c, any value tuned on it in their place, tokens
 * resolved as layerProps resolves them. */
export function propsOf(l: CompiledLayer, lt: number, c: Compiled, theme: string): Record<string, any> {
  const p = layerProps(l, lt, c, theme);
  const o = tuned[l.id];
  if (o) for (const k in o) p[k] = resolve(o[k], c.tokens, theme);
  return p;
}

/** A code element's "param:<name>" props at this time, by name: what its page reads (MOGA_CODE.params). */
export function params(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k in p) if (k.startsWith('param:')) out[k.slice(6)] = p[k];
  return out;
}

// a shape's path, from its kind (ellipse, polygon, star) or its own d
export { drawsPath, pathOf } from '../core/shapes.ts';
