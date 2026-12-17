// A box drawn from a layer or track lane's empty space on the timeline panel (docs/decisions/timeline.md §7.1): it picks
// the elements whose clips it touches, with its left and right edges as their stretch (with Alt, only the stretch); a
// press there that does not move lets the pick go, and on a track's gap picks the gap (timeline-gaps.ts).
import type { GestureResponderEvent } from 'nsh';
import { scoped } from '../scope';
import { selection } from '../store';
import { inContent } from '../ui/zoom';
import { pickStretch, pickWithStretch } from './feedback';
import { clipsInBox, topOf, type LaneSlot } from './key-pick';
import { rows } from './timeline-rows';
import { DRAG_PX } from './param-looks';
import { keyBox } from './held-picked';
import { pickGap, pickedGap } from './timeline-gaps';

/** A box being drawn from a lane's empty space, in points from the lanes' top-left (null: none); with Alt it picks only
 * its stretch. */
export const laneBox = scoped<{ x0: number; y0: number; x1: number; y1: number; alone: boolean } | null>(null);

/** A layer or track lane's empty space (row `row` of `lanes`, at `per` seconds a point): dragged, it draws a box that
 * picks the elements whose clips it touches, its left and right edges their stretch (Alt: the stretch alone); pressed,
 * it lets the pick go. */
export function laneBoxGesture(row: string, lanes: () => readonly LaneSlot[], per: () => number) {
  let page = { x: 0, y: 0 };
  let origin = { x: 0, y: 0 };
  let alone = false;
  return {
    onStartShouldSetResponder: () => true,
    onResponderGrant: (e: GestureResponderEvent) => {
      const c = inContent(e);
      page = { x: c.pageX, y: c.pageY };
      origin = { x: e.locationX, y: topOf(lanes(), row) + e.locationY };
      alone = !!e.modifiers?.alt;
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const c = inContent(e);
      const dx = c.pageX - page.x;
      const dy = c.pageY - page.y;
      if (!laneBox() && Math.hypot(dx, dy) < DRAG_PX) return;
      laneBox.set({ x0: origin.x, y0: origin.y, x1: origin.x + dx, y1: origin.y + dy, alone });
    },
    onResponderRelease: () => {
      const b = laneBox();
      laneBox.set(null);
      pickedGap.set(null);
      if (!b) {
        // a press on a track's gap picks it (Delete closes it); anywhere else it lets the pick go
        selection.set(null);
        if (rows()?.layout === 'tracks') pickGap(row, origin.x * per());
        return;
      }
      const fps = rows()?.fps ?? 30;
      const frame = (x: number) => Math.round(Math.max(0, x * per()) * fps) / fps;
      const [t0, t1] = [frame(Math.min(b.x0, b.x1)), frame(Math.max(b.x0, b.x1))];
      if (t1 <= t0) return;
      const ids = b.alone ? [] : clipsInBox(lanes(), b.y0, b.y1, t0, t1);
      if (ids.length)
        pickWithStretch(
          ids.map((layer) => ({ scene: '', layer })),
          t0,
          t1,
        );
      else pickStretch(t0, t1);
    },
    onResponderTerminate: () => laneBox.set(null),
  };
}

/** The box being drawn over the lanes, keyframes' (timeline-keys.tsx) or elements', where it is drawn. */
export function drawnBox() {
  const b = keyBox() ?? laneBox();
  const at = b && { left: Math.min(b.x0, b.x1), top: Math.min(b.y0, b.y1), width: Math.abs(b.x1 - b.x0), height: Math.abs(b.y1 - b.y0) };
  return at && { at, id: keyBox() ? 'timeline-key-box' : 'timeline-lane-box' };
}
