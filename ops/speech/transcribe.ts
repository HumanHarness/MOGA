// Transcribing one media file on this computer (#1871): its sound read at 16 kHz mono, the stretches where someone
// speaks found (vad.ts), each read by the speech model (sense-voice.ts) and made into timed words (words.ts). Nothing
// leaves the computer: the models are fetched once (files.ts) and run here, on the desktop and in the browser tab
// alike (runtime.ts). Progress is told as it goes; the caller's signal stops it between segments.
//
// The sound is never held whole (#2083): six hours of it is 1.4 GB of samples. It is decoded twice, as a stream each
// time: once to find the segments, keeping only the VAD's scores, then again to read each segment, keeping only the
// stretch that segment needs. The second decode costs a few percent of the run and leaves every word as one pass
// over the whole sound made it.
//
// Speech too quiet to be written down well is told apart from silence (#1871): where the first pass met sound under what
// level.ts raises to a level the models hear, those parts alone are read once more, raised further, and only asked
// whether someone speaks in them (quiet). A recording at a working level has none, and is read as before.
//
// A run says how far it got after each segment (kept), as a TranscribeRun; given one back (resume), a later run of the
// same file starts after its last segment instead of from the start (#2084), and ends with the same words. Where it is
// kept is the caller's: on the desktop, ops/speech/runs.ts.
import type { SpeechSegment, Transcript, TranscriptWord } from '../../core/transcript.ts';
import { sampleChunks } from '../media-read.ts';
import { RATE } from './fbank.ts';
import { SPEECH_FILES, SPEECH_MODEL, speechFile } from './files.ts';
import { faintOnly, leveled } from './level.ts';
import { loadSenseVoice, type Recognised, type Recogniser, type SpeechLanguage } from './sense-voice.ts';
import { segmentsOf, speechScores } from './vad.ts';
import { wordsOf } from './words.ts';

/** The steps a transcription reports, in order, each with how far it got out of its own total. */
/** Seconds of sound read either side of a segment: with them the model hears a word's onset, which also lifts what it
 * hears (on SenseVoice's own test recordings the first words start at most 0.12 s from where sherpa-onnx puts them
 * instead of 0.18 s, and the Japanese sentence gets its comma and number as sherpa-onnx writes them). */
const MARGIN = 0.2;

/** Seconds of quiet speech in all worth telling of: less is as often a knock, a laugh or a cow (of 250 ESC-50 noises
 * peaking at −62 dBFS, 16 have some and 6 a second or more; a sentence has several). */
const QUIET_LEAST = 1;

export type TranscribeStep = 'fetch' | 'read' | 'find' | 'transcribe';
export type TranscribeProgress = (step: TranscribeStep, done: number, total: number) => void;

export type Transcribed = Pick<Transcript, 'duration' | 'lang' | 'by' | 'segments' | 'words' | 'quiet'>;

/** 2: the sound is leveled (#2444), so a run kept before found its segments in other samples. 3: it says where
 * speech is too quiet (quiet). */
export const RUN_VERSION = 3;

/** How far a run got: the segments it found (those read so far with the ends their words gave them), how many it has
 * read, their words, and how long each language was heard. */
export type TranscribeRun = {
  version: typeof RUN_VERSION;
  by: string;
  /** the language it was asked for, or auto */
  asked: SpeechLanguage;
  duration: number;
  segments: SpeechSegment[];
  /** stretches of speech too quiet to be written down well (core/transcript.ts) */
  quiet: SpeechSegment[];
  read: number;
  words: TranscriptWord[];
  langs: [string, number][];
};

/** Transcribes a media file's sound. `lang` names the language spoken, or leaves it to the model (auto). */
export async function transcribeFile(
  file: string,
  o: {
    lang?: SpeechLanguage;
    signal?: AbortSignal;
    progress?: TranscribeProgress;
    /** an earlier run of this same file that stopped: used when it was made by this model and asked the same */
    resume?: TranscribeRun;
    /** told after each segment how far the run got; it changes as the run goes on, so read it before returning */
    kept?: (run: TranscribeRun) => void;
    /** reads the segments, several at once when it can; without one the model is loaded here and reads them in turn */
    recogniser?: Recogniser;
  } = {},
): Promise<Transcribed> {
  const say = (step: TranscribeStep, done: number, total: number) => o.progress?.(step, done, total);
  const asked = o.lang ?? 'auto';
  const earlier = o.resume && o.resume.version === RUN_VERSION && o.resume.by === SPEECH_MODEL && o.resume.asked === asked ? o.resume : undefined;
  const needs = { vad: !earlier, model: !o.recogniser, tokens: !o.recogniser };
  const [vad, model, tokens] = await Promise.all(
    (['vad', 'model', 'tokens'] as const).map((k) =>
      needs[k]
        ? speechFile(SPEECH_FILES[k], {
            ...(o.signal ? { signal: o.signal } : {}),
            onProgress: (d) => k === 'model' && say('fetch', d.received, d.total ?? SPEECH_FILES.model.size),
          })
        : undefined,
    ),
  );
  o.signal?.throwIfAborted();
  // quiet speech is raised before either pass hears it (level.ts)
  const decoded = () => floats(sampleChunks(file, { rate: RATE, channels: 1, ...(o.signal ? { signal: o.signal } : {}) }));
  const sound = (faint?: () => void) => leveled(decoded(), RATE, faint);
  // reading and finding are one pass over the sound; a run that resumes has its segments already
  say('read', 0, 1);
  say('find', 0, 1);
  let duration: number, segments: SpeechSegment[], quiet: SpeechSegment[];
  if (earlier) ({ duration, segments, quiet } = earlier);
  else {
    const within = o.signal ? { signal: o.signal } : {};
    let faint = false;
    const found = await speechScores(
      sound(() => (faint = true)),
      vad!,
      within,
    );
    duration = found.samples / RATE;
    segments = segmentsOf(found.scores, duration);
    quiet = faint ? segmentsOf((await speechScores(faintOnly(decoded(), RATE), vad!, { ...within, gaps: true })).scores, duration) : [];
    if (quiet.reduce((n, s) => n + s.end - s.start, 0) < QUIET_LEAST) quiet = [];
  }
  const first = earlier?.read ?? 0;
  const sv = o.recogniser ?? (await loadSenseVoice(model!, new TextDecoder().decode(tokens!)));
  const words: TranscriptWord[] = earlier?.words ?? [];
  const langs = new Map<string, number>(earlier?.langs);
  const stretches = new Stretches(first < segments.length ? sound() : empty());
  if (first < segments.length) stretches.drop(Math.floor(Math.max(0, segments[first]!.start - MARGIN) * RATE));
  // Segments are read several at once and their words taken in order, so a run stopped anywhere is kept as one that
  // read them in turn. The words are the same as well: the one thing a segment takes from the one before it is where
  // that one's speech ended, and a segment read before that was known is read again when it changes its start.
  const reading: Reading[] = [];
  let next = first;
  const read = (r: Pick<Reading, 'samples'>) => {
    const heard = sv.recognise(r.samples, { lang: asked });
    heard.catch(() => {}); // told when its turn comes
    return heard;
  };
  try {
    for (let i = first; i < segments.length; i++) {
      o.signal?.throwIfAborted();
      say('transcribe', i, segments.length);
      // enough in hand that no reader waits while a long segment holds up the order
      for (; next < segments.length && reading.length < (sv.size > 1 ? sv.size * 4 : 1); next++) {
        const [from, to] = stretchOf(segments, next, duration);
        const at = Math.floor(from * RATE);
        const samples = await stretches.read(at, Math.ceil(to * RATE));
        reading.push({ from, to, at, samples, heard: read({ samples }) });
        // the next segment reads from its own start less MARGIN at the earliest
        const after = segments[next + 1];
        if (after) stretches.drop(Math.floor(Math.max(0, after.start - MARGIN) * RATE));
      }
      const r = reading.shift()!;
      const s = segments[i]!;
      const [from] = stretchOf(segments, i, duration);
      if (from !== r.from) {
        r.samples = r.samples.slice(Math.floor(from * RATE) - r.at);
        r.heard = read(r);
      }
      const heard = await r.heard;
      if (heard.lang) langs.set(heard.lang, (langs.get(heard.lang) ?? 0) + (s.end - s.start));
      const said = wordsOf(heard.tokens, { start: from, end: r.to });
      const last = said.at(-1);
      // the segment reaches the words heard in its margin; its last word ends with it, as one without a margin does
      if (said.length) s.start = Math.min(s.start, said[0]!.start);
      if (last) s.end = last.end = Math.max(last.start, s.end);
      words.push(...said);
      o.kept?.({ version: RUN_VERSION, by: SPEECH_MODEL, asked, duration, segments, quiet, read: i + 1, words, langs: [...langs] });
    }
  } finally {
    await stretches.close();
    if (!o.recogniser) await sv.release();
  }
  say('transcribe', segments.length, segments.length);
  const lang = o.lang && o.lang !== 'auto' ? o.lang : ([...langs].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '');
  return { duration, lang, by: SPEECH_MODEL, segments, words, ...(quiet.length ? { quiet } : {}) };
}

/** A segment being read: the seconds it was given, the sample they start at, the sound, and what was heard in it. */
type Reading = { from: number; to: number; at: number; samples: Float32Array; heard: Promise<Recognised> };

/** The seconds a segment is read from and to: MARGIN of sound either side, short of its neighbours, so a word whose
 * onset is softer than the VAD wakes for is heard from its start. */
function stretchOf(segments: SpeechSegment[], i: number, duration: number): [number, number] {
  const s = segments[i]!;
  return [Math.max(i > 0 ? segments[i - 1]!.end : 0, s.start - MARGIN), Math.min(i + 1 < segments.length ? segments[i + 1]!.start : duration, s.end + MARGIN)];
}

/** 16-bit samples as the floats the models read. */
async function* floats(chunks: AsyncIterable<Int16Array>): AsyncGenerator<Float32Array> {
  for await (const c of chunks) {
    const f = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) f[i] = c[i]! / 32768;
    yield f;
  }
}

async function* empty(): AsyncGenerator<Float32Array> {}

/** Stretches of a stream of samples, read in order: it holds the samples from the earliest one still to be read up to
 * the last one read, so its memory is one segment's whatever the sound's length. */
export class Stretches {
  private readonly it: AsyncIterator<Float32Array>;
  private held = new Float32Array(1 << 16);
  private length = 0;
  /** the sample held[0] is */
  private base = 0;
  /** samples the stream has given */
  private seen = 0;
  private done = false;

  constructor(sound: AsyncIterable<Float32Array>) {
    this.it = sound[Symbol.asyncIterator]();
  }

  /** Samples `from` to `to` (fewer where the sound ends first), never before what drop let go. */
  async read(from: number, to: number): Promise<Float32Array> {
    if (from < this.base) throw new Error(`speech: sample ${from} was let go (held from ${this.base})`);
    while (!this.done && this.seen < to) {
      const r = await this.it.next();
      if (r.done) this.done = true;
      else this.take(r.value);
    }
    return this.held.slice(Math.min(from, this.seen) - this.base, Math.min(to, this.seen) - this.base);
  }

  /** Lets go of the samples before `at`: no later read asks for them. */
  drop(at: number) {
    if (at <= this.base) return;
    const cut = Math.min(at, this.seen) - this.base;
    this.held.copyWithin(0, cut, this.length);
    this.length -= cut;
    this.base = at;
  }

  async close() {
    if (!this.done) await this.it.return?.();
  }

  private take(chunk: Float32Array) {
    const start = this.seen;
    this.seen += chunk.length;
    // what drop already let go of is never held (the sound between two segments far apart)
    const skip = Math.max(0, this.base - start);
    if (skip >= chunk.length) return;
    const part = chunk.subarray(skip);
    if (this.length + part.length > this.held.length) {
      const grown = new Float32Array(Math.max(this.held.length * 2, this.length + part.length));
      grown.set(this.held.subarray(0, this.length));
      this.held = grown;
    }
    this.held.set(part, this.length);
    this.length += part.length;
  }
}
