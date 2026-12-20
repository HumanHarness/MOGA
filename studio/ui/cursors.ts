// The pointer's shape over the Studio, one rule per kind of thing under it, so the same gesture always looks the same.
// Views set it with `style={{ cursor: … }}` from these, never a string of their own.
//
// - Time moved by a sideways drag (a play bar, a range's ends, the space around compare mode's frames): the hand, open
//   on hover and closed while held (scrubCursor).
// - Something picked up and moved somewhere else (a panel by its header, tab or rail switch; a preview tab; the
//   selection toolbar and a comment's card by their empty surface; a curve's point): the same hand (dragCursor).
// - A number changed by dragging across it (a value field, a score chip): the sideways arrows (VALUE_DRAG).
// - A clip's edge on the timeline, dragged to trim it: the same sideways arrows (TRIM).
// - A line between two things moved sideways (a timeline divider): the column resize arrows (DIVIDER); up and down (the
//   curve area's foot): the row resize arrows (ROW_DIVIDER).
// - A floating surface's corner, dragged to size it (the selection toolbar): the diagonal arrows (cornerCursor).
// - A place a point is set on precisely (the easing curve's box): the crosshair (PRECISE).
// - A button that takes no press right now: not-allowed (DISABLED).
// - Something pressed to open it, that is not a button (a tick on the play bar): the pointing hand (POINTER).
// - A picked element's transform handle on the frame: the resize arrows the way it pulls, as the box is turned
//   (resizeCursor); its turn handle and the ring just outside a corner: the hand, closed while turning (turnCursor),
//   until NSH has a turning shape.
// Panel splitters and links take NSH's own (the resize arrows, the pointing hand), and the frame itself keeps the
// arrow: a click picks, a drag boxes or circles.

export type Cursor =
  | 'grab'
  | 'grabbing'
  | 'ew-resize'
  | 'col-resize'
  | 'row-resize'
  | 'nwse-resize'
  | 'nesw-resize'
  | 'ns-resize'
  | 'crosshair'
  | 'not-allowed'
  | 'pointer'
  | 'default';

/** Over something whose sideways drag moves time: open while the pointer rests on it, closed while it is held. */
export const scrubCursor = (held: boolean): Cursor => (held ? 'grabbing' : 'grab');
/** Over something picked up and moved (a panel, a tab, the toolbar, a curve's point): the same hand. */
export const dragCursor = (held: boolean): Cursor => (held ? 'grabbing' : 'grab');
/** A number dragged across to change it. */
export const VALUE_DRAG: Cursor = 'ew-resize';
/** A clip's head or tail on the timeline, dragged to trim it. */
export const TRIM: Cursor = 'ew-resize';
/** A divider dragged sideways. */
export const DIVIDER: Cursor = 'col-resize';
/** A divider dragged up and down. */
export const ROW_DIVIDER: Cursor = 'row-resize';
/** A corner dragged to size what it belongs to: top left and bottom right one way, the other two the other. */
export const cornerCursor = (c: 'tl' | 'tr' | 'bl' | 'br'): Cursor => (c === 'tl' || c === 'br' ? 'nwse-resize' : 'nesw-resize');
/** A box a point is set on precisely. */
export const PRECISE: Cursor = 'crosshair';
/** A button that takes no press right now. */
export const DISABLED: Cursor = 'not-allowed';
/** The plain arrow: where a press picks (the preview's frame) or nothing is dragged. */
export const ARROW: Cursor = 'default';
/** Something pressed to open it that is not drawn as a button. */
export const POINTER: Cursor = 'pointer';
/** A transform handle pulled at `deg` on screen (0: sideways, 90: up and down, y down), to the nearest of the four arrows. */
export const resizeCursor = (deg: number): Cursor => (['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const)[Math.round(deg / 45) % 4]!;
/** The transform box's turn handle, or the ring outside a corner: open while the pointer rests there, closed while turning. */
export const turnCursor = (held: boolean): Cursor => (held ? 'grabbing' : 'grab');
