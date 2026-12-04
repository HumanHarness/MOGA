// The browser's own right-click menu (Back, Reload, Save as, Print, Inspect…) is a web page's, not MOGA's: a page that
// shows MOGA (the web Studio, the stage in the preview, the desktop app's web view of it) turns it off wherever nothing
// of MOGA's answers the right click. It stays where it serves the person: in a field (paste, spelling), on text they
// selected (copy, look up) and on a link (open in a new tab, copy its address). A view with a menu of its own (NSH's
// onContextMenu) has already taken the event; this only acts on what nobody took, and never stops it reaching anyone.

/** What a right-click falls on, as much of a DOM element as the choice reads. */
type Spot = { closest(selector: string): unknown; isContentEditable?: boolean };
type Box = { left: number; right: number; top: number; bottom: number };
type Picked = {
  isCollapsed: boolean;
  rangeCount: number;
  getRangeAt(i: number): { getClientRects(): ArrayLike<Box> };
};

/** Fields and links: their own menus are the browser's (paste and spelling; open or copy a link). */
const KEEPS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), a[href]';

/** Whether a right-click at `x`, `y` on `target` keeps the browser's menu: on a field, a link, or text that is selected. */
export function keepsBrowserMenu(target: unknown, x: number, y: number, selection: Picked | null): boolean {
  const spot = target as Spot | null;
  if (typeof spot?.closest !== 'function') return false;
  if (spot.isContentEditable || spot.closest(KEEPS)) return true;
  if (!selection || selection.isCollapsed) return false;
  for (let i = 0; i < selection.rangeCount; i++)
    for (const r of Array.from(selection.getRangeAt(i).getClientRects())) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  return false;
}

/** Turns the browser's menu off in `win` wherever no menu of the page's own and no field, link or selection answers. */
export function quietMenu(win: Window): void {
  // bubbling on the window: every handler of the page (NSH's, on its root) has had the event first
  win.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;
    // the innermost target: a field inside a component's shadow root is still a field
    const target = (e.composedPath()[0] as unknown) ?? e.target;
    if (!keepsBrowserMenu(target, e.clientX, e.clientY, win.getSelection())) e.preventDefault();
  });
}
