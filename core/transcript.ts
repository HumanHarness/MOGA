// A transcript (#1871): the words spoken in one media file, each with the seconds of the file it starts and ends at,
// kept in the project as transcripts/<media id>.json. The transcribe operation writes it from a speech model run on the
// person's own computer; an outside agent may write the same file with a tool of its own. Captions and cutting by
// what was said read it (#1859). It names the file's fingerprint (core/library.ts MediaEntry.hash) so a reader knows
// when the file has changed under it.

export const TRANSCRIPT_VERSION = 1;

/** One word as heard. CJK speech has no spaces, so there each character is a word. */
export type TranscriptWord = {
  text: string;
  /** seconds into the media file */
  start: number;
  end: number;
  /** who spoke it, once speakers are told apart (not yet: #1871) */
  speaker?: string;
};

/** A stretch of the file where someone speaks; the gaps between them are silence. */
export type SpeechSegment = { start: number; end: number };

export type Transcript = {
  version: typeof TRANSCRIPT_VERSION;
  /** the media id it transcribes ("media:<id>" names the file) */
  media: string;
  /** the file's fingerprint when it was transcribed */
  hash: string;
  /** seconds of sound */
  duration: number;
  /** the language spoken, as the model named it (zh, en, ja, ko, yue), or the one it was asked for */
  lang: string;
  /** what wrote it: a model's name and version, or an outside tool's */
  by: string;
  /** when it was written (ISO 8601) */
  made: string;
  segments: SpeechSegment[];
  words: TranscriptWord[];
  /** Stretches where someone speaks too quietly to be written down well: words are missing or wrong there, and a stretch
   * may be in none of `segments`. Left out when there are none, or when what wrote it does not say. */
  quiet?: SpeechSegment[];
};

/** Where a media file's transcript lives in its project, relative to the project. */
export const transcriptPath = (id: string) => `transcripts/${id}.json`;

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** A transcript read from its file, checked; throws saying what is wrong. */
export function parseTranscript(v: unknown): Transcript {
  const t = v as Transcript;
  if (!t || typeof t !== 'object') throw new Error('a transcript is a JSON object');
  if (t.version !== TRANSCRIPT_VERSION) throw new Error(`transcript version ${String(t.version)} is not ${TRANSCRIPT_VERSION}`);
  for (const k of ['media', 'hash', 'lang', 'by', 'made'] as const) if (typeof t[k] !== 'string') throw new Error(`a transcript's ${k} is a string`);
  if (!finite(t.duration) || t.duration < 0) throw new Error("a transcript's duration is seconds");
  const spans = (list: unknown, what: string) => {
    if (!Array.isArray(list)) throw new Error(`a transcript's ${what} is a list`);
    let last = -Infinity;
    for (const s of list as SpeechSegment[]) {
      if (!finite(s?.start) || !finite(s.end) || s.start < 0 || s.end < s.start) throw new Error(`each of a transcript's ${what} has start <= end, in seconds`);
      if (s.start < last) throw new Error(`a transcript's ${what} are in time order`);
      last = s.start;
    }
  };
  spans(t.segments, 'segments');
  spans(t.words, 'words');
  if (t.quiet !== undefined) spans(t.quiet, 'quiet');
  if (t.words.some((w) => typeof w.text !== 'string' || (w.speaker !== undefined && typeof w.speaker !== 'string')))
    throw new Error("each of a transcript's words has its text");
  return t;
}

export const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Words as they are written down: a space between two, except beside a Chinese or Japanese character. */
export const transcriptText = (words: string[]) =>
  words.reduce((said, w) => said + (said && !CJK.test(w[0] ?? '') && !CJK.test([...said].findLast((c) => !/\p{P}/u.test(c)) ?? '') ? ' ' : '') + w, '');
