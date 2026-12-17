// Transcribing one media file on this computer (#1871): its sound read at 16 kHz mono, the stretches where someone
// speaks found (vad.ts), each read by the speech model (sense-voice.ts) and made into timed words (words.ts). Nothing
// leaves the computer: the models are fetched once (files.ts) and run here, on the desktop and in the browser tab
// alike (runtime.ts). Progress is told as it goes; the caller's signal stops it between segments.
import type { SpeechSegment, Transcript, TranscriptWord } from '../../core/transcript.ts';
import { samplesOf } from '../media-read.ts';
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

/** Transcribes a media file's sound. `lang` names the language spoken, or leaves it to the model (auto). */
export async function transcribeFile(
  file: string,
  o: { lang?: SpeechLanguage; signal?: AbortSignal; progress?: TranscribeProgress } = {},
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
  say('read', 0, 1);
  const pcm = await samplesOf(file, { rate: RATE, channels: 1 });
  const samples = Float32Array.from(pcm, (v) => v / 32768);
  const duration = samples.length / RATE;
  o.signal?.throwIfAborted();
  say('find', 0, 1);
  const segments: SpeechSegment[] = segmentsOf(await speechScores(samples, vad!, o.signal ? { signal: o.signal } : {}), duration);
  const sv = await loadSenseVoice(model!, new TextDecoder().decode(tokens!));
  const words: TranscriptWord[] = [];
  const langs = new Map<string, number>();
  try {
    for (let i = 0; i < segments.length; i++) {
      o.signal?.throwIfAborted();
      say('transcribe', i, segments.length);
      const s = segments[i]!;
      // read with MARGIN of sound either side, short of the next segment, so a word whose onset is softer than the VAD
      // wakes for is heard from its start
      const from = Math.max(i > 0 ? segments[i - 1]!.end : 0, s.start - MARGIN);
      const to = Math.min(i + 1 < segments.length ? segments[i + 1]!.start : duration, s.end + MARGIN);
      const heard = await sv.recognise(samples.subarray(Math.floor(from * RATE), Math.ceil(to * RATE)), { lang: o.lang ?? 'auto' });
      if (heard.lang) langs.set(heard.lang, (langs.get(heard.lang) ?? 0) + (s.end - s.start));
      const said = wordsOf(heard.tokens, { start: from, end: to });
      const last = said.at(-1);
      // the segment reaches the words heard in its margin; its last word ends with it, as one without a margin does
      if (said.length) s.start = Math.min(s.start, said[0]!.start);
      if (last) s.end = last.end = Math.max(last.start, s.end);
      words.push(...said);
    }
  } finally {
    await sv.release();
  }
  say('transcribe', segments.length, segments.length);
  const lang = o.lang && o.lang !== 'auto' ? o.lang : ([...langs].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '');
  return { duration, lang, by: SPEECH_MODEL, segments, words };
}
