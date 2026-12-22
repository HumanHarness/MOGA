// A value tuned by hand: the stage follows it once per display frame (frameGate), and two values are the same within a
// slider's float steps (sameValue). Written once as the hand lets go by held-value.ts. Kept free of the UI so the rules
// can be tested alone (test/value-tune.test.ts).

/** Post the latest value from the input event before paint. Waiting for the animation
 * callback to post to the stage would give the overlay a head start. Further events
 * share one pending value until the next frame. */
export function frameGate<T>(send: (v: T) => void, frame: (f: () => void) => unknown) {
  let next: { v: T } | null = null;
  let waiting = false;
  function flush() {
    const n = next;
    next = null;
    if (n) send(n.v);
  }
  function tick() {
    if (!next) {
      waiting = false;
      return;
    }
    frame(tick);
    flush();
  }
  return {
    push(v: T) {
      next = { v };
      if (waiting) return;
      waiting = true;
      queueMicrotask(flush);
      frame(tick);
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
