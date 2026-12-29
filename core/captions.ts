// Captions from what is said (docs/decisions/media.md#captions): the words of each sound's transcript
// (core/transcript.ts) that its clip still plays, at the composition's time they are heard, put together into lines a
// person can read. The composition's sounds say where a file plays (core/sound-track.ts PlacedSound): however finely a
// recording is cut, sped up or moved, a word cut out has no line and one kept is shown as it is heard. Pure: the
// operation add_captions (ops/registry/captions.ts) reads the files and writes the lines.
import { CJK, transcriptText, type TranscriptWord } from './transcript.ts';

/** Where a file plays: from `at` on the composition's clock for `dur` seconds, from `in` seconds into the file at its
 * own speed, or along `map` ([seconds from `at`, second of the file], joined by straight lines). */
export type Played = { at: number; dur: number; in?: number; map?: [number, number][] };
/** A word as it is heard, and which of its transcript's words it is. */
export type Heard = TranscriptWord & { of?: TranscriptWord[]; n?: number };
export type Line = { text: string; start: number; end: number };

/** A pause this long ends a line, in seconds: the next words are another thing said. */
const PAUSE = 0.6;
/** A line stays this long after its last word, when nothing is said meanwhile, and is up for at least `LEAST`. */
const LINGER = 0.4;
const LEAST = 0.8;
/** A gap between two lines shorter than this is closed: the text would blink. */
const BLINK = 0.3;

/** The words of a file a sound plays, at the times they are heard, in the order they are. A word cut in two belongs to
 * the side that plays its middle, so it is in one line of the two. */
export function heard(words: TranscriptWord[], p: Played): Heard[] {
  const map: [number, number][] = p.map ?? [
    [0, p.in ?? 0],
    [p.dur, (p.in ?? 0) + p.dur],
  ];
  const out: Heard[] = [];
  for (let k = 1; k < map.length; k++) {
    const [a, from] = map[k - 1]!;
    const [b, to] = map[k]!;
    // held on a frame or played backwards: nothing is said
    if (to <= from || b <= a) continue;
    const at = (s: number) => p.at + Math.min(p.dur, Math.max(0, a + ((Math.min(to, Math.max(from, s)) - from) * (b - a)) / (to - from)));
    for (const [n, w] of words.entries()) {
      const middle = (w.start + w.end) / 2;
      if (middle < from || middle >= to || a + ((middle - from) * (b - a)) / (to - from) >= p.dur) continue;
      out.push({ ...w, start: at(w.start), end: at(w.end), of: words, n });
    }
  }
  return out;
}

/** Whether a sound plays any of a stretch of its file, forwards. */
export function plays(span: { start: number; end: number }, p: Played): boolean {
  const map = p.map ?? [
    [0, p.in ?? 0],
    [p.dur, (p.in ?? 0) + p.dur],
  ];
  return map.slice(1).some(([, to], k) => span.start < to! && span.end > map[k]![1]!);
}

/** The sounds in as few lanes as hold them without two at once: a conversation cut together is one lane, two people
 * speaking over each other are two, so their words never mix in a line. */
export function lanesOf<T extends Played>(sounds: T[]): T[][] {
  const out: T[][] = [];
  for (const s of [...sounds].sort((a, b) => a.at - b.at)) {
    const free = out.find((l) => l.at(-1)!.at + l.at(-1)!.dur <= s.at + 0.001);
    if (free) free.push(s);
    else out.push([s]);
  }
  return out;
}

const width = (text: string) => [...text].reduce((n, c) => n + (CJK.test(c) || /[\uac00-\ud7af\uff00-\uffef]/.test(c) ? 1 : 0.5), 0);
const ENDS = /[.!?。！？…]["'”’」』)]*$/;
const CLAUSE = /[,;:，、；：]["'”’」』)]*$/;

/** The places in `words` where a word of the language ends: a CJK character is a word of the transcript, but a line
 * broken inside 时间 reads badly. */
function wordEnds(words: TranscriptWord[]): Set<number> {
  const text = words.map((w) => w.text).join('');
  const ends = new Set([...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].map((s) => s.index + s.segment.length));
  let n = 0;
  return new Set(words.flatMap((w, k) => (ends.has((n += w.text.length)) ? [k + 1] : [])));
}

/** A sentence in lines of at most `most` wide, halved where it reads best: after a comma, at a pause, near the middle. */
function broken(words: TranscriptWord[], most: number): TranscriptWord[][] {
  const said = (from: number, to: number) => width(transcriptText(words.slice(from, to).map((w) => w.text)));
  const all = said(0, words.length);
  if (all <= most || words.length < 2) return [words];
  const ends = wordEnds(words);
  let best = { k: 1, score: -Infinity };
  for (let k = 1; k < words.length; k++) {
    const off = Math.abs(said(0, k) / all - 0.5);
    const gap = Math.max(0, words[k]!.start - words[k - 1]!.end);
    const score = -off * 2 + (CLAUSE.test(words[k - 1]!.text) ? 0.6 : 0) + Math.min(gap, 0.5) - (ends.has(k) ? 0 : 1);
    if (score > best.score) best = { k, score };
  }
  return [...broken(words.slice(0, best.k), most), ...broken(words.slice(best.k), most)];
}

/** Whether a word begins something new after the one before it: its sentence, or after a pause, or past a cut that took
 * the end of a sentence with it or went to another recording. A cut inside a sentence (a hesitation taken out) does not. */
function begins(w: Heard, before: Heard): boolean {
  if (ENDS.test(before.text) || w.start - before.end > PAUSE) return true;
  if (!before.of || before.n === undefined || w.n === undefined) return false;
  return w.of !== before.of || w.n <= before.n || before.of.slice(before.n, w.n).some((x) => ENDS.test(x.text));
}

/** Words heard one after another as lines at most `most` wide (a CJK character is 1, a Latin letter 0.5): a line ends
 * with its sentence, at a pause, or where it is too wide. Each is up from its first word until a moment after its last,
 * never over the next, and none outlasts `end`. */
export function captionLines(words: Heard[], most: number, end: number): Line[] {
  const said = [...words].sort((a, b) => a.start - b.start);
  const sentences: Heard[][] = [];
  for (const w of said) {
    const last = sentences.at(-1);
    const before = last?.at(-1);
    if (!before || begins(w, before)) sentences.push([w]);
    else last!.push(w);
  }
  const lines = sentences
    .flatMap((s) => broken(s, most))
    // a Chinese or Japanese caption carries no comma or full stop at its end
    .map((l) => ({ text: transcriptText(l.map((w) => w.text)).replace(/[，。、；：]$/, ''), start: l[0]!.start, end: l.at(-1)!.end }))
    .filter((l) => /[\p{L}\p{N}]/u.test(l.text));
  return lines.map((l, k) => {
    const next = lines[k + 1]?.start ?? end;
    const until = Math.max(l.end + LINGER, l.start + LEAST);
    return { ...l, end: Math.min(next, end, next - until < BLINK ? next : until) };
  });
}
