// A sound's waveform as the timeline draws it (ops/waveform.ts, docs/decisions/timeline.md#clips): its pyramid's shape,
// then a level's tiles.

export const waveformInputs = {
  waveform: {
    type: 'object',
    required: ['src'],
    properties: {
      src: { type: 'string', minLength: 1, description: 'A sound or video in the project (media:<id> or its path) or a linked reference' },
      level: { type: 'integer', minimum: 0, description: 'A level of its pyramid, 0 the finest; with tile' },
      tile: { type: 'integer', minimum: 0, description: 'A tile of that level, of `tile` bins each' },
    },
  },
} as const;

export type WaveformResults = {
  waveform:
    | {
        /** `ready`: the pyramid is kept; `working`: being worked out, ask again; `none`: the file has no sound */
        state: 'working' | 'none';
      }
    | {
        state: 'ready';
        /** seconds a bin of the finest level spans */
        bin: number;
        /** bins of a level in one bin of the level above */
        factor: number;
        /** how many bins each level holds, finest first */
        levels: number[];
        /** bins in a tile */
        tile: number;
        /** seconds of sound */
        duration: number;
        /** with level and tile: its bins' lowest and highest samples interleaved, signed bytes (-127…127), base64 */
        peaks?: string;
      };
};
