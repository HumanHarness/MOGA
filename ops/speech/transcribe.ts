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
// A run says how far it got after each segment (kept), as a TranscribeRun; given one back (resume), a later run of the
// same file starts after its last segment instead of from the start (#2084), and ends with the same words. Where it is
// kept is the caller's: on the desktop, ops/speech/runs.ts.
import type { SpeechSegment, Transcript, TranscriptWord } from '../../core/transcript.ts';
import { sampleChunks } from '../media-read.ts';
import { RATE } from './fbank.ts';
import { SPEECH_FILES, SPEECH_MODEL, speechFile } from './files.ts';
import { loadSenseVoice, type SpeechLanguage } from './sense-voice.ts';
import { segmentsOf, speechScores } from './vad.ts';
import { wordsOf } from './words.ts';

/** The steps a transcription reports, in order, each with how far it got out of its own total. */
/** Seconds of sound read either side of a segment: with them the model hears a word's onset, which also lifts what it
 * hears (on SenseVoice's own test recordings the first words start at most 0.12 s from where sherpa-onnx puts them
 * instead of 0.18 s, and the Japanese sentence gets its comma and number as sherpa-onnx writes them). */
const MARGIN = 0.2;

export type TranscribeStep = 'fetch' | 'read' | 'find' | 'transcribe';
export type TranscribeProgress = (step: TranscribeStep, done: number, total: number) => void;

export type Transcribed = Pick<Transcript, 'duration' | 'lang' | 'by' | 'segments' | 'words'>;

export const RUN_VERSION = 1;

/** How far a run got: the segments it found (those read so far with the ends their words gave them), how many it has
 * read, their words, and how long each language was heard. */
export type TranscribeRun = {
  version: typeof RUN_VERSION;
  by: string;
  /** the language it was asked for, or auto */
  asked: SpeechLanguage;
  duration: number;
  segments: SpeechSegment[];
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
  } = {},
): Promise<Transcribed> {
  const say = (step: TranscribeStep, done: number, total: number) => o.progress?.(step, done, total);
  const [model, tokens, vad] = await Promise.all(
    (['model', 'tokens', 'vad'] as const).map((k) =>
      speechFile(SPEECH_FILES[k], {
        ...(o.signal ? { signal: o.signal } : {}),
        onProgress: (d) => k === 'model' && say('fetch', d.received, d.total ?? SPEECH_FILES.model.size),
      }),
    ),
  );
  o.signal?.throwIfAborted();
  const sound = () => floats(sampleChunks(file, { rate: RATE, channels: 1, ...(o.signal ? { signal: o.signal } : {}) }));
  const asked = o.lang ?? 'auto';
  const earlier = o.resume && o.resume.version === RUN_VERSION && o.resume.by === SPEECH_MODEL && o.resume.asked === asked ? o.resume : undefined;
  // reading and finding are one pass over the sound; a run that resumes has its segments already
  say('read', 0, 1);
  say('find', 0, 1);
  let duration: number, segments: SpeechSegment[];
  if (earlier) ({ duration, segments } = earlier);
  else {
    const found = await speechScores(sound(), vad!, o.signal ? { signal: o.signal } : {});
    duration = found.samples / RATE;
    segments = segmentsOf(found.scores, duration);
  }
  const first = earlier?.read ?? 0;
  const sv = await loadSenseVoice(model!, new TextDecoder().decode(tokens!));
  const words: TranscriptWord[] = earlier?.words ?? [];
  const langs = new Map<string, number>(earlier?.langs);
  const stretches = new Stretches(first < segments.length ? sound() : empty());
  if (first < segments.length) stretches.drop(Math.floor(Math.max(0, segments[first]!.start - MARGIN) * RATE));
  try {
    for (let i = first; i < segments.length; i++) {
      o.signal?.throwIfAborted();
      say('transcribe', i, segments.length);
      const s = segments[i]!;
      // read with MARGIN of sound either side, short of the next segment, so a word whose onset is softer than the VAD
      // wakes for is heard from its start
      const from = Math.max(i > 0 ? segments[i - 1]!.end : 0, s.start - MARGIN);
      const to = Math.min(i + 1 < segments.length ? segments[i + 1]!.start : duration, s.end + MARGIN);
      const heard = await sv.recognise(await stretches.read(Math.floor(from * RATE), Math.ceil(to * RATE)), { lang: o.lang ?? 'auto' });
      if (heard.lang) langs.set(heard.lang, (langs.get(heard.lang) ?? 0) + (s.end - s.start));
      const said = wordsOf(heard.tokens, { start: from, end: to });
      const last = said.at(-1);
      // the segment reaches the words heard in its margin; its last word ends with it, as one without a margin does
      if (said.length) s.start = Math.min(s.start, said[0]!.start);
      if (last) s.end = last.end = Math.max(last.start, s.end);
      words.push(...said);
      // the next segment reads from its own start less MARGIN at the earliest
      const next = segments[i + 1];
      if (next) stretches.drop(Math.floor(Math.max(0, next.start - MARGIN) * RATE));
      o.kept?.({ version: RUN_VERSION, by: SPEECH_MODEL, asked, duration, segments, read: i + 1, words, langs: [...langs] });
    }
  } finally {
    await stretches.close();
    await sv.release();
  }
  say('transcribe', segments.length, segments.length);
  const lang = o.lang && o.lang !== 'auto' ? o.lang : ([...langs].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '');
  return { duration, lang, by: SPEECH_MODEL, segments, words };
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
