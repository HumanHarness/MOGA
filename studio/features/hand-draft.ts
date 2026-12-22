// Where a control is under the hand when its value comes from an answer (an extension's panel, a unit worked out from the
// source): it stays there after the hand lets go until that answer is in, so it never jumps back to an older one while the
// stage keeps the new value. Kept free of the UI (test/panel-handoff.test.ts).
export function handDraft<T>(show: (at: T | null) => void) {
  let on = false;
  let gesture = 0;
  return {
    /** The hand moved it; true when that starts a gesture. */
    move(v: T): boolean {
      const first = !on;
      if (first) gesture++;
      on = true;
      show(v);
      return first;
    },
    /** The hand let go; `answered` resolves once the value shown has what it did. A newer gesture keeps its own. */
    release(answered: Promise<unknown>) {
      on = false;
      const mine = gesture;
      const drop = () => {
        if (mine === gesture) show(null);
      };
      void answered.then(drop, drop);
    },
    held: () => on,
  };
}
