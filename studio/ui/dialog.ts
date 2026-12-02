// A dialog's box: the width it was drawn at, but never more than a share of the window across or down, so a short or
// narrow window (a browser on an iPad, a split screen) shows all of it. A dialog's body is a Scroll with class "shrink":
// what does not fit scrolls there, while its title and buttons stay in view. design-lint (style/dialog-fit) holds
// every Dialog to it.

/** The most of the window a dialog takes across and down. */
export const DIALOG_MAX = { width: '92%', height: '88%' } as const;

/** The box; `place` puts a dialog that does not sit in the middle (the palette, near the top) and sets its own limit down. */
export function dialogBox<P extends Record<string, number | string>>(width: number, place?: P) {
  return { width, maxWidth: DIALOG_MAX.width, maxHeight: DIALOG_MAX.height, ...place } as const;
}
