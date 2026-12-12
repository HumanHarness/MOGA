// Which seconds of the film this device plays live as fast as the film runs (docs/decisions/studio.md#baked-frames,
// "Live or baked"). The stage counts the frames it paints itself while playing, and those its clock skipped between them
// (runtime/frame-pace.ts), and sends each second's count; a second is heavy when it skipped more than a tenth of them,
// light otherwise. A light second is not baked: drawing it costs less than reading it back from the disk, and its frames would
// only fill the disk. A heavy one is baked at once (bake-preview.ts). The book is per film and look (composition, theme,
// motion, sizes, renderer), by second number, kept across edits: an edit that makes a light second heavy shows on the next
// play through it, which bakes it then.
import { perScope } from '../scope';
import { paceOf, record, type Book } from './pace-book';

const own = perScope(() => ({
  books: new Map<string, Book>(),
  key: '',
  heavy: null as ((second: number) => void) | null,
}));

/** The book of the film and look shown now (bake-preview.ts sets it with each view); `heavy` hears a second that just
 * became heavy. */
export function paceView(key: string, heavy: ((second: number) => void) | null) {
  const o = own();
  o.key = key;
  o.heavy = heavy;
}

/** The book for `key`. */
export function bookOf(key: string): Book {
  const o = own();
  let b = o.books.get(key);
  if (!b) o.books.set(key, (b = new Map()));
  return b;
}

/** Whether `second` of the view shown was seen dropping frames live. */
export const dropsFrames = (second: number) => {
  const o = own();
  return !!o.key && paceOf(bookOf(o.key), second) === 'heavy';
};

/** The seconds of the view shown seen playing live in time: their baked frames are the first to go for space. */
export const playsInTime = (): number[] => {
  const o = own();
  return o.key ? [...bookOf(o.key)].filter(([, e]) => e.pace === 'light').map(([s]) => s) : [];
};

/** The stage's "pace" message (runtime/host.ts). */
export function heardPace(m: { second?: number; frames?: number; skipped?: number }) {
  const o = own();
  if (!o.key || m.second === undefined || !m.frames || m.skipped === undefined) return;
  if (record(bookOf(o.key), m.second, m.frames, m.skipped).turnedHeavy) o.heavy?.(m.second);
}
