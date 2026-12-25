// A list read again from the server: every item in it is a new object, though most say what they said before.

/** `now` with each item that says the same as the one of its key in `was` replaced by that one, so what is drawn for it
 * stays: a row made again while a click is on its way to it never hears the click. */
export function keepSame<T>(was: readonly T[], now: readonly T[], keyOf: (t: T) => string): T[] {
  const before = new Map(was.map((t) => [keyOf(t), t]));
  return now.map((t) => {
    const old = before.get(keyOf(t));
    return old !== undefined && JSON.stringify(old) === JSON.stringify(t) ? old : t;
  });
}

/** A list the server was not asked for yet, or has not said: told from one it said is empty by being this one. */
export const UNREAD: never[] = [];
