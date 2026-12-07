// PROTOTYPE (throwaway, on its own branch): the selection toolbar resized like a window, by any of its four corners.
// Its size is kept on this device (moga.toolbar-size) and comes back the next time it opens; until a person sizes it,
// it is wider in a wider window and shows two rows of cards in a tall one. The height it is given goes to the 已选/附近
// cards: as many rows as fit, the row still scrolling sideways. Let go, the height snaps to the rows it shows.
import { signal, Storage, View, type GestureResponderEvent } from 'nsh';
import { inContent } from '../ui/zoom';
import { TOUCH } from '../ui/touch';
import type { floating } from '../ui/floating';
import { t as tr } from 'nsh/i18n';

type Size = { w: number; h: number | null };
const KEY = 'moga.toolbar-size';
/** The narrowest it goes: the path, the range's bar and its five buttons still on their rows. */
export const MIN_W = 400;
/** Its width until a person sizes it: a third of the window, between the old fixed 480 and 720. */
export const defaultW = (areaW: number) => Math.round(Math.max(480, Math.min(720, areaW * 0.34)));
/** Rows of cards until a person sizes it: two once the window is tall enough to leave the frame room. */
export const defaultRows = (areaH: number) => (areaH >= 1000 ? 2 : 1);
/** The gap between rows of cards (--space-2). */
export const ROW_GAP = 8;

export const kept = signal<Size | null>(null);
void Storage.getItem(KEY).then((v) => {
  try {
    const p = v && JSON.parse(v);
    if (p && typeof p.w === 'number') kept.set({ w: p.w, h: typeof p.h === 'number' ? p.h : null });
  } catch {
    // a size from another version: the default again
  }
});
const keep = (s: Size) => {
  kept.set(s);
  void Storage.setItem(KEY, JSON.stringify(s));
};
/** Back to the default size (a double press on a corner). */
export const forget = () => {
  kept.set(null);
  void Storage.removeItem(KEY);
};

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const CURSOR: Record<Corner, 'nwse-resize' | 'nesw-resize'> = { tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize' };
/** A corner's grip: a finger's size on a touch screen. */
const GRIP = TOUCH ? 32 : 20;

/**
 * The four corners. `now` is the toolbar's size as drawn, `fixed` the height of everything but the cards, `rowH` one
 * row of cards: the height snaps to whole rows when let go, never under one row.
 */
export function ResizeCorners(props: {
  float: ReturnType<typeof floating>;
  now: () => { w: number; h: number };
  fixed: () => number;
  rowH: () => number;
  shown: () => boolean;
}) {
  const live = signal<Corner | null>(null);
  let from = { px: 0, py: 0, x: 0, b: 0, w: 0, h: 0 };
  let lastTap = 0;
  const minH = () => props.fixed() + props.rowH();
  const grip = (c: Corner) => ({
    onStartShouldSetResponder: () => true,
    onResponderGrant: (raw: GestureResponderEvent) => {
      const e = inContent(raw);
      const p = props.float.place();
      const n = props.now();
      from = { px: e.pageX, py: e.pageY, x: p.x, b: p.b, w: n.w, h: n.h };
      const t = Date.now();
      // a double press: back to the default size, and this press moves nothing
      if (t - lastTap < 350) {
        lastTap = 0;
        return forget();
      }
      lastTap = t;
      live.set(c);
    },
    onResponderMove: (raw: GestureResponderEvent) => {
      if (live() !== c) return;
      const e = inContent(raw);
      const dx = e.pageX - from.px;
      const dy = e.pageY - from.py;
      const area = props.float.area();
      const left = c === 'tl' || c === 'bl';
      const top = c === 'tl' || c === 'tr';
      const maxW = left ? from.x + from.w : area.w - from.x;
      const w = Math.round(Math.max(MIN_W, Math.min(maxW, from.w + (left ? -dx : dx))));
      const maxH = top ? area.h - from.b : from.b + from.h;
      const h = Math.round(Math.max(minH(), Math.min(maxH, from.h + (top ? -dy : dy))));
      props.float.moveTo({ x: left ? from.x + from.w - w : from.x, b: top ? from.b : from.b + from.h - h });
      kept.set({ w, h });
    },
    onResponderRelease: () => done(),
    onResponderTerminate: () => done(),
  });
  const done = () => {
    if (!live()) return;
    live.set(null);
    const s = kept();
    if (!s || s.h == null) return;
    // snap to the rows that fit, from the bottom edge for the top corners and from the top for the bottom ones
    const rows = rowsFor(s.h, props.fixed(), props.rowH());
    const h = Math.round(props.fixed() + rows * props.rowH() + (rows - 1) * ROW_GAP);
    const p = props.float.place();
    if (from.b !== p.b) props.float.moveTo({ x: p.x, b: p.b + (s.h - h) });
    keep({ w: s.w, h });
    props.float.keep();
  };
  const at: Record<Corner, object> = {
    tl: { left: 0, top: 0 },
    tr: { right: 0, top: 0 },
    bl: { left: 0, bottom: 0 },
    br: { right: 0, bottom: 0 },
  };
  return (
    <>
      {(['tl', 'tr', 'bl', 'br'] as Corner[]).map((c) => (
        <View
          {...grip(c)}
          class="absolute items-center justify-center"
          style={{ ...at[c], width: GRIP, height: GRIP, cursor: CURSOR[c] }}
          accessibilityLabel={tr('toolbar.resize')}
          testID={`toolbar-corner-${c}`}
        >
          {/* a dot where the corner can be taken, while the toolbar is raised or a corner held */}
          <If when={props.shown() || live() === c}>
            <View
              class={`rounded-(--radius-full) ${live() === c ? 'bg-primary' : 'bg-on-primary-container/40'}`}
              style={{ width: 6, height: 6, pointerEvents: 'none' }}
            />
          </If>
        </View>
      ))}
    </>
  );
}

/** How many rows of cards a toolbar this tall holds. */
export const rowsFor = (h: number, fixed: number, rowH: number) => (rowH > 0 ? Math.max(1, Math.floor((h - fixed + ROW_GAP) / (rowH + ROW_GAP))) : 1);
