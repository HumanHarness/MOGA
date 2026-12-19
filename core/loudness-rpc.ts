// A composition's loudness (docs/decisions/media.md#loudness): the inputs the operation registry and the Studio's
// client share for measure_loudness and normalize_loudness, and what each answers (ops/registry/loudness.ts).

const composition = { type: 'string', minLength: 1 } as const;
const elements = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  minItems: 1,
  description: "Sounds (an <Audio>, or a <Video>'s own sound) by id or path: each one alone, in place of the whole mix",
} as const;

export const loudnessInputs = {
  measure_loudness: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition,
      raw: { type: 'boolean', default: false, description: "Measure the mix without the composition's master gain and limiter" },
      elements,
    },
  },
  normalize_loudness: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition,
      preset: { enum: ['streaming', 'apple', 'podcast', 'broadcast', 'atsc'], default: 'streaming' },
      loudness: { type: 'number', minimum: -70, maximum: 0, description: 'Integrated loudness to bring it to, LUFS (in place of the preset’s)' },
      truePeak: { type: 'number', minimum: -20, maximum: 0, description: 'True-peak ceiling, dBTP (in place of the preset’s)' },
      max_gain: { type: 'number', minimum: 0, maximum: 20, default: 20, description: 'The most the mix is raised, dB' },
      off: { type: 'boolean', description: 'Take the master away: no gain, no limiter' },
      elements,
    },
  },
} as const;

/** A mix's loudness, rounded to a tenth: LUFS, LU and dBTP; null where a silent mix has none. */
type Measured = { integrated: number | null; truePeak: number | null };

/** One sound heard alone, and what normalize_loudness did to its volume. */
export type SoundLoudness = Measured & { element: string; range: number | null; silent: boolean };
export type SoundNormalized = {
  element: string;
  before: Measured;
  after: Measured;
  /** dB added to its volume */
  gain: number;
  /** its volume now (a keyed volume's keys are each scaled by the gain) */
  volume: number | 'keyed';
  note?: string;
};

export type LoudnessResults = {
  measure_loudness:
    | { composition: string; sounds: SoundLoudness[] }
    | (Measured & {
        composition: string;
        range: number | null;
        maxMomentary: number | null;
        maxShortTerm: number | null;
        silent: boolean;
        /** the deepest the master's limiter went, dB */
        limited?: number;
        master?: { loudness?: number; gain?: number; truePeak?: number };
        /** how far the mix is from the loudness it was brought to, LU */
        drift?: number;
        note?: string;
        warning?: string;
      });
  normalize_loudness:
    | { composition: string; off: true }
    | { composition: string; loudness: number; truePeak: number; sounds: SoundNormalized[] }
    | {
        composition: string;
        loudness: number;
        gain: number;
        truePeak: number;
        before: Measured;
        after: Measured & { range: number | null };
        limited?: number;
        note?: string;
      };
};
