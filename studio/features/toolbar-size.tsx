// The selection toolbar resized like a window, by any of its four corners ([decision](../../docs/decisions/studio.md#floating-surfaces)).
// Its size is kept on this device (moga.toolbar-size) and comes back the next time it opens; until a person sizes it,
// it is wider in a wider window and shows two rows of cards in a tall one. The height it is given goes to the 已选/附近
// cards: as many rows as fit, the row still scrolling sideways. Let go, the height snaps to the rows it shows; it is the
// most the toolbar takes, so fewer cards make it shorter. A rounded bracket shows at a corner while the pointer is near it.
import { Canvas, signal, Storage, token, View, type GestureResponderEvent } from 'nsh';
import { inContent } from '../ui/zoom';
import { TOUCH } from '../ui/touch';
import { cornerCursor } from '../ui/cursors';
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
/** A corner's grip: a finger's size on a touch screen. It reaches past the toolbar's edge (`OUT`), so the pointer finds
 * it coming from outside, and only a little way in, off the controls. */
const GRIP = TOUCH ? 48 : 36;
const OUT = TOUCH ? 12 : 8;
/** The bracket drawn in a corner: this far outside the toolbar's edge, as thick, its curve the toolbar's corner
 * (--radius-xl) grown by that gap, so it follows the toolbar round like a focus frame. */
const GAP = 4;
const STROKE = 3;
const CURVE = 28 + GAP;
/** How far the bracket runs from the corner along each edge: past the grip, over the toolbar (it takes no presses). */
const SPAN = OUT + CURVE + 12;

/** Whether a corner is being dragged: the toolbar keeps the height being dragged out until the corner is let go. */
export const sizing = signal(false);

/**
 * The four corners. `now` is the toolbar's size as drawn, `fixed` the height of everything but the cards, `rowH` one
 * row of cards: the height snaps to whole rows when let go, never under one row. A corner shows its bracket while the
 * pointer is near it, or while it is held; on a touch screen (no pointer) all four show while the toolbar is raised.
 */
export function ResizeCorners(props: {
  float: ReturnType<typeof floating>;
  now: () => { w: number; h: number };
  fixed: () => number;
  rowH: () => number;
  shown: () => boolean;
}) {
  const live = signal<Corner | null>(null);
  const near = signal<Corner | null>(null);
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
      sizing.set(true);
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
    sizing.set(false);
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
    tl: { left: -OUT, top: -OUT },
    tr: { right: -OUT, top: -OUT },
    bl: { left: -OUT, bottom: -OUT },
    br: { right: -OUT, bottom: -OUT },
  };
  const showing = (c: Corner) => live() === c || (TOUCH ? props.shown() : near() === c);
  return (
    <>
      {/* the brackets under the grips, taking no presses: a press near a corner is always the grip's */}
      {(['tl', 'tr', 'bl', 'br'] as Corner[]).map((c) => (
        <If when={showing(c)}>
          <View class="absolute" style={{ ...at[c], width: SPAN, height: SPAN, pointerEvents: 'none' }}>
            <Bracket corner={c} held={live() === c} />
          </View>
        </If>
      ))}
      {(['tl', 'tr', 'bl', 'br'] as Corner[]).map((c) => (
        <View
          {...grip(c)}
          onMouseEnter={() => near.set(c)}
          onMouseLeave={() => near() === c && near.set(null)}
          class="absolute"
          style={{ ...at[c], width: GRIP, height: GRIP, cursor: cornerCursor(c) }}
          accessibilityLabel={tr('toolbar.resize')}
          testID={`toolbar-corner-${c}`}
        />
      ))}
    </>
  );
}

/** One corner of a frame just outside the toolbar: its curve and a short straight run along each edge. Drawn, not a
 * border (the Studio draws no lines round boxes): in the primary colour, a little thicker while it is held. */
function Bracket(props: { corner: Corner; held: boolean }) {
  return (
    <Canvas
      style={{ width: SPAN, height: SPAN }}
      draw={(cx, size) => {
        const { width: w, height: h } = size;
        cx.clearRect(0, 0, w, h);
        cx.save();
        // drawn as the top-left corner, mirrored into the others
        if (props.corner === 'tr' || props.corner === 'br') {
          cx.translate(w, 0);
          cx.scale(-1, 1);
        }
        if (props.corner === 'bl' || props.corner === 'br') {
          cx.translate(0, h);
          cx.scale(1, -1);
        }
        const o = OUT - GAP;
        const r = CURVE;
        cx.lineWidth = props.held ? STROKE + 1 : STROKE;
        cx.lineCap = 'round';
        cx.strokeStyle = token('primary') as string;
        cx.beginPath();
        cx.moveTo(o, h - STROKE);
        cx.lineTo(o, o + r);
        cx.arcTo(o, o, o + r, o, r);
        cx.lineTo(w - STROKE, o);
        cx.stroke();
        cx.restore();
      }}
      testID={`toolbar-corner-${props.corner}-bracket`}
    />
  );
}

/** How many rows of cards a toolbar this tall holds. */
export const rowsFor = (h: number, fixed: number, rowH: number) => (rowH > 0 ? Math.max(1, Math.floor((h - fixed + ROW_GAP) / (rowH + ROW_GAP))) : 1);
