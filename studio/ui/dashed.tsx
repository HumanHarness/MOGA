// A dashed outline drawn of short filled blocks along a box's four edges: what is gone (a compare tab's removed stretch
// on the play bar, an element's ghost on the after frame). Fills, not a border: the Studio draws no lines
// (scripts/design-lint.ts style/line), and a dash in a label's own colour reads as "was here".
import { View } from 'nsh';

/** One dash and the gap after it, along an edge (px). */
const DASH = 6;
const GAP = 4;

/** Where the dashes of an edge `length` long go: whole dashes from each end inwards, the last one cut short. */
export function dashes(length: number, dash = DASH, gap = GAP): { at: number; len: number }[] {
  const out: { at: number; len: number }[] = [];
  for (let at = 0; at < length; at += dash + gap) out.push({ at, len: Math.min(dash, length - at) });
  return out;
}

/** A `w` × `h` box's dashed outline, `t` thick, in `fill` (a bg-* class), placed at `left`, `top` in its parent. */
export function Dashed(p: { left: number; top: number; w: number; h: number; t?: number; fill: string; testID?: string }) {
  const t = () => p.t ?? 2;
  const side = (style: { left: number; top: number; width: number; height: number }) => (
    <View class={`absolute ${p.fill}`} style={{ ...style, pointerEvents: 'none' }} />
  );
  return (
    <View class="absolute" style={{ left: p.left, top: p.top, width: p.w, height: p.h, pointerEvents: 'none' }} testID={p.testID}>
      {dashes(p.w).map((d) => side({ left: d.at, top: 0, width: d.len, height: t() }))}
      {dashes(p.w).map((d) => side({ left: d.at, top: p.h - t(), width: d.len, height: t() }))}
      {dashes(Math.max(0, p.h - 2 * t())).map((d) => side({ left: 0, top: t() + d.at, width: t(), height: d.len }))}
      {dashes(Math.max(0, p.h - 2 * t())).map((d) => side({ left: p.w - t(), top: t() + d.at, width: t(), height: d.len }))}
    </View>
  );
}
