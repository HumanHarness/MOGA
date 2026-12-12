// Which seconds of the film play live as fast as the film runs, from the stage's timing of them (live-pace.ts): the
// rule alone, with no state of the Studio, so it can be tested.

export type Pace = 'light' | 'heavy';
export type Entry = { pace: Pace; light: number };
export type Book = Map<number, Entry>;

/** A second that skips more than this share of the frames the clock passed through drops frames live. On a Mac mini
 * with a 144 Hz display the promo's seconds that keep up skipped at most 3 of 60, the two that do not 8–14
 * (bench/live-or-bake, section C): 6 of 60 sits between them. */
export const HEAVY_SKIPS = 0.1;
/** Plays through a heavy second in a row that must come out light before it counts as light again: a second near the
 * line is baked rather than flip between baked and live. */
export const BACK_TO_LIGHT = 2;

/** Takes one second's count into the book (frames painted live, frames skipped between them); answers what the second
 * is now and whether it just became heavy. */
export function record(book: Book, second: number, frames: number, skipped: number): { pace: Pace; turnedHeavy: boolean } {
  const was = book.get(second);
  if (skipped > HEAVY_SKIPS * (frames + skipped)) {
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
