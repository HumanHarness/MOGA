import { MAX_POINTS, performanceKeys, type PerformanceInput } from '../../core/performance-keys.ts';
import type { Operation } from '../operation.ts';

const ms = { type: 'number', minimum: 0 };
const unit = { type: 'number', minimum: 0, maximum: 1 };

export const PERFORMANCE_KEYS: Operation = {
  name: 'performance_keys',
  fr: 'FR1.1',
  description:
    'Turn one channel of recorded pointer, pen or MIDI input into editable numeric keyframes. Returns {value, count}. Pass value to set_tsx_attr on a numeric attribute to replace its entire animation. Read-only. Keep the takes to remap them or undo a retake.',
  input: {
    type: 'object',
    required: ['takes', 'channel'],
    properties: {
      channel: {
        type: 'string',
        enum: ['x', 'y', 'pressure', 'pressed', 'cc'],
        description: 'Choose one recorded value. pressed switches on down and off on up.',
      },
      low: { type: 'number', description: 'Output at zero or release for pressed and pressure. Default 0.' },
      high: { type: 'number', description: 'Output at one, a press for pressed, or MIDI value 127. Default 1. Can be less than low.' },
      glideMs: {
        ...ms,
        description: 'Maximum time spent moving into a pointer sample after a pause, in ms. Default 100. Zero makes steps. Pressed and MIDI always use steps.',
      },
      takes: {
        type: 'array',
        minItems: 1,
        maxItems: 32,
        description: `Original from 0 and optional retakes on the same clock. At most ${MAX_POINTS} points total. Latest take wins until its end, exclusive except for the final instant of the original.`,
        items: {
          type: 'object',
          required: ['from', 'to', 'points'],
          additionalProperties: false,
          properties: {
            from: { ...ms, description: 'Start in milliseconds from the element start.' },
            to: { ...ms, description: 'End in milliseconds from the element start.' },
            points: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_POINTS,
              description:
                'Ordered points starting at from. Use down, move, up with normalized x, y and optional pressure, or cc with a single MIDI controller’s 7-bit value.',
              items: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['ms', 'kind', 'x', 'y'],
                    additionalProperties: false,
                    properties: { ms, kind: { type: 'string', enum: ['down', 'move', 'up'] }, x: unit, y: unit, pressure: unit },
                  },
                  {
                    type: 'object',
                    required: ['ms', 'kind', 'value'],
                    additionalProperties: false,
                    properties: { ms, kind: { type: 'string', enum: ['cc'] }, value: { type: 'integer', minimum: 0, maximum: 127 } },
                  },
                ],
              },
            },
          },
        },
      },
    },
  },
  run: (_, i) => performanceKeys(i as PerformanceInput),
};
