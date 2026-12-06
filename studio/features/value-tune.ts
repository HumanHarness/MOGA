// A value tuned by hand (a keyframe's value dragged, typed or picked; a keyframe held and dragged): the stage follows it
// once per display frame, and it is written once, as the value closes, only when it changed. Kept free of the UI so the
// rules can be tested alone (test/value-tune.test.ts).

/** Says the latest value at most once per display frame: a value pushed while one waits replaces it, so an older value
 * never comes after a newer one; `drop` forgets the one waiting. */
export function frameGate<T>(send: (v: T) => void, frame: (f: () => void) => unknown) {
  let next: { v: T } | null = null;
  let waiting = false;
  return {
    push(v: T) {
      next = { v };
      if (waiting) return;
      waiting = true;
      frame(() => {
        waiting = false;
        const n = next;
        next = null;
        if (n) send(n.v);
      });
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

/** What closing a value writes: the value tuned, when it was tuned and differs from what it held as it opened; else
 * nothing (no history entry). */
export function toWrite(name: string, from: unknown, tuned: Record<string, unknown>): { value: unknown } | null {
  if (!(name in tuned)) return null;
  return sameValue(tuned[name], from) ? null : { value: tuned[name] };
}
