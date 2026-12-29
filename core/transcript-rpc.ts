// The operations that write down what is said in a media file and read it back (ops/registry/transcribe.ts), as the
// Studio calls them.
import type { NotedJob } from './render-rpc.ts';

const media = { type: 'string', minLength: 1, description: 'The file: "media:<id>" (search kind media) or its path under media/' } as const;

export const transcriptInputs = {
  transcribe: {
    type: 'object',
    required: ['media'],
    properties: {
      media,
      lang: {
        enum: ['auto', 'zh', 'en', 'yue', 'ja', 'ko'],
        description: 'The language spoken (zh, en, ja, ko, yue), or auto (the default) to let the model tell',
      },
      download: {
        type: 'boolean',
        description:
          'false: do not fetch the speech model if it is not on this device yet, say how much it is instead (default true: the job fetches it first, once)',
      },
      replace: { type: 'boolean', description: 'Transcribe again even when a transcript of this file as it is now exists' },
      background: { type: 'boolean', description: 'Hand back the job at once (follow it with jobs, stop it with cancel)' },
    },
  },
  transcript: {
    type: 'object',
    required: ['media'],
    properties: {
      media,
      from: { type: 'number', minimum: 0, description: 'Seconds of the file to start at' },
      to: { type: 'number', minimum: 0, description: 'Seconds of the file to end at' },
    },
  },
} as const;

/** What an answer says of a transcript: where it is and how much it holds, not its words. */
export type TranscriptSummary = {
  media: string;
  file: string;
  lang: string;
  duration: number;
  segments: number;
  words: number;
  by: string;
  /** Someone speaks in it too quietly to be written down well: [start, end] of each stretch, in seconds of the file. */
  quiet?: [number, number][];
  /** The file changed since it was transcribed. */
  stale?: true;
};

export type TranscriptResults = {
  transcribe: TranscriptSummary | NotedJob;
  transcript:
    | (Omit<TranscriptSummary, 'segments' | 'words'> & {
        /** [start, end], seconds of the file. */
        segments: [number, number][];
        /** [text, start, end] and who spoke it, when known. */
        words: ([string, number, number] | [string, number, number, string])[];
      })
    | null;
};
