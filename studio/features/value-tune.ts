// A value tuned by hand: the stage follows it in the same turn (turnGate), and two values are the same within a
// slider's float steps (sameValue). Written once as the hand lets go by held-value.ts. Kept free of the UI so the rules
// can be tested alone (test/value-tune.test.ts).

/** Says the latest value pushed in one turn of JS, as that turn ends. It never waits for a display frame: a frame
 * callback runs as the frame is already being drawn, so a value kept for it misses that frame and shows one later, for
 * as long as the hand keeps moving (#1834: 11 ms more at p90 on a 60 Hz screen). Nothing is flooded without the wait:
 * NSH delivers a move at most every 8 ms, and each stage draws only the newest value it was told
 * (studio/ext/moga-native/src/stage.rs, runtime/engine-stage.ts `drawLatest`). */
export function turnGate<T>(send: (v: T) => void) {
  let next: { v: T } | null = null;
  let waiting = false;
  function flush() {
    waiting = false;
    const n = next;
    next = null;
    if (n) send(n.v);
  }
  return {
    push(v: T) {
      next = { v };
      if (waiting) return;
      waiting = true;
      queueMicrotask(flush);
    },
    drop() {
      next = null;
    },
  };
}

/** Two values the same: numbers within a millionth (a slider's float steps), anything else as JSON. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
  return JSON.stringify(a) === JSON.stringify(b);
}
