// Which seconds of the film play live as fast as the film runs, from the stage's timing of them (live-pace.ts): the
// rule alone, with no state of the Studio, so it can be tested.

export type Pace = 'light' | 'heavy';
export type Entry = { pace: Pace; light: number };
export type Book = Map<number, Entry>;

/** A second whose 95th percentile gap is over this many frame budgets (1000 / fps ms) drops frames live. 1.5 keeps a
 * display whose refresh is not a multiple of the film's rate (13.9 / 20.8 ms at 60 fps on 144 Hz) light. */
export const HEAVY = 1.5;
/** Plays through a heavy second in a row that must come out light before it counts as light again: a second near the
 * line is baked rather than flip between baked and live. */
export const BACK_TO_LIGHT = 2;

/** Takes one second's timing into the book; answers what the second is now and whether it just became heavy. */
export function record(book: Book, second: number, p95Ms: number, fps: number): { pace: Pace; turnedHeavy: boolean } {
  const was = book.get(second);
  if (p95Ms > (HEAVY * 1000) / fps) {
    book.set(second, { pace: 'heavy', light: 0 });
    return { pace: 'heavy', turnedHeavy: was?.pace !== 'heavy' };
  }
  if (was?.pace === 'heavy') {
    const light = was.light + 1;
    const pace = light >= BACK_TO_LIGHT ? 'light' : 'heavy';
    book.set(second, { pace, light: pace === 'light' ? 0 : light });
    return { pace, turnedHeavy: false };
  }
  book.set(second, { pace: 'light', light: 0 });
  return { pace: 'light', turnedHeavy: false };
}

/** What `second` is in the book: undefined until it was played live. */
export const paceOf = (book: Book, second: number): Pace | undefined => book.get(second)?.pace;
