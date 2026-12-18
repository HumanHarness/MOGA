// An element's props as the stage draws them: its own at a time, with any value tuned in the Studio and not yet written
// in their place (the host's tune, protocol.ts Stage.tune; renders never tune), and a code element's params.
import { layerProps, resolve } from '../core/core.ts';
import { spaceOf } from '../core/depth.ts';
import type { Compiled, CompiledLayer } from '../core/types.ts';

/** Values tuned and not yet written: element id → prop → value, drawn over the document's own at every time until
 * the host takes them back. */
let tuned: Record<string, Record<string, unknown>> = {};
export function tune(over: Record<string, Record<string, unknown>> | null) {
  tuned = over ?? {};
}
export const hasTune = (id: string) => Object.hasOwn(tuned, id);

/** The inline composition open in the Studio. Its children keep their placements. Its ancestors
 * supply DOM containers only; their placements, cameras, grounds and transitions belong outside this tab. */
let openGroup = '';
type GroupView = { id: string; camera: string; path: Set<string>; contents: Set<string> };
let groupView: { c: Compiled; group: GroupView | null } | undefined;
export function viewGroup(id: string) {
  if (openGroup === id) return;
  openGroup = id;
  groupView = undefined;
}
export function viewedGroup(c: Compiled): GroupView | null {
  if (!openGroup) return null;
  if (groupView?.c === c) return groupView.group;
  const byId = new Map(c.groups.map((g) => [g.id, g]));
  const opened = byId.get(openGroup);
  if (!opened) {
    groupView = { c, group: null };
    return null;
  }
  const path = new Set<string>();
  for (let g: typeof opened | undefined = opened; g; g = g.parent === null ? undefined : byId.get(g.parent)) path.add(g.id);
  const contents = new Set([openGroup]);
  for (const g of c.groups) if (g.parent !== null && contents.has(g.parent)) contents.add(g.id);
  const group = { id: openGroup, camera: spaceOf(c, opened).id, path, contents };
  groupView = { c, group };
  return group;
}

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
  if (o)
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && 'key' in v) {
        if ('still' in v) p[k] = resolve(v.still, c.tokens, theme);
      } else p[k] = resolve(v, c.tokens, theme);
    }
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
