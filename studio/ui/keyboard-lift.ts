// How much of a view the on-screen keyboard covers (a phone, an iPad without its keys, a browser on either), so what
// sits at its foot (the chat's composer) rises above the keyboard instead of typing out of sight. NSH tells the keyboard
// as its height over the root view (`keyboardFrame`; on the web from the visual viewport, less what the browser has
// already scrolled away); this is that height less the room between the view's foot and the root's. A keyboard of
// keys, and every desktop, has none: nothing moves.
import { effect, keyboardFrame, signal, untracked, windowSize, type ViewRef } from 'nsh';

/** Give the view to `ref`; `lift()` is how far its foot is under the keyboard (px, 0 with none). */
export function keyboardLift() {
  const lift = signal(0);
  let view: ViewRef | undefined;
  let asked = 0;
  const measure = (kb: number, root: number) => {
    const turn = ++asked;
    if (!kb || !view) {
      lift.set(0);
      return;
    }
    void view.measure().then((m) => {
      // a later keyboard, window or layout answers instead
      if (turn !== asked || !m) return;
      const below = root - (m.pagePosition.y + m.bounds.size.height);
      lift.set(Math.max(0, Math.round(kb - below)));
    });
  };
  effect(() => measure(keyboardFrame().height, windowSize().height));
  return {
    lift,
    ref: (r: ViewRef) => (view = r),
    /** The view moved or changed size (a layout around it made room for the keyboard itself): measured again. */
    onLayout: () => measure(untracked(keyboardFrame).height, untracked(windowSize).height),
  };
}
