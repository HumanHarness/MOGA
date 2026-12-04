// A dialog's box: the width it was drawn at, but never more than a share of the window across or down, so a short or
// narrow window (a browser on an iPad, a split screen) shows all of it. A dialog's body is a Scroll with class "shrink":
// what does not fit scrolls there, while its title and buttons stay in view. design-lint (style/dialog-fit) holds
// every Dialog to it. Over an on-screen keyboard (a phone) it sits in what the keyboard leaves, so a field and the
// buttons under it stay in view.
import { keyboardFrame, windowSize } from 'nsh';

/** The most of the window a dialog takes across and down. */
export const DIALOG_MAX = { width: '92%', height: '88%' } as const;

export function dialogBox(width: number) {
  const kb = keyboardFrame().height;
  if (!kb) return { width, maxWidth: DIALOG_MAX.width, maxHeight: DIALOG_MAX.height } as const;
  return { width, maxWidth: DIALOG_MAX.width, maxHeight: Math.max(0, (windowSize().height - kb) * 0.88), marginBottom: kb } as const;
}
