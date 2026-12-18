// A composition's loudness (docs/decisions/media.md#loudness): the inputs the operation registry and the Studio's
// client share for measure_loudness and normalize_loudness, and what each answers (ops/registry/loudness.ts).

const composition = { type: 'string', minLength: 1 } as const;

export const loudnessInputs = {
  measure_loudness: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition,
      raw: { type: 'boolean', default: false, description: "Measure the mix without the composition's master gain and limiter" },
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
    },
  },
} as const;

/** A mix's loudness, rounded to a tenth: LUFS, LU and dBTP; null where a silent mix has none. */
type Measured = { integrated: number | null; truePeak: number | null };

export type LoudnessResults = {
  measure_loudness: Measured & {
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
  };
  normalize_loudness:
    | { composition: string; off: true }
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
