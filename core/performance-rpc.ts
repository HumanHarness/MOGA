import type { TsxLines, TsxTree } from './tsx-tree.ts';
import type { GraphFile } from './node-places.ts';
import { MAX_POINTS } from './performance-keys.ts';

export type AppliedTake = { path: string; tree: TsxTree; text: string; lines: TsxLines[]; places: GraphFile | null; placesWhy?: string };

const ms = { type: 'number', minimum: 0 } as const;
const unit = { type: 'number', minimum: 0, maximum: 1 } as const;

export const mapping = {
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
} as const;
export const take = {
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
} as const;

export const applyTakeInput = {
  type: 'object',
  required: ['path', 'take', 'targets'],
  properties: {
    expected: {
      type: 'string',
      pattern: '^[a-f0-9]{16}$',
      description: 'Optional fingerprint of the TSX source at recording time. A different file aborts the edit.',
    },
    path: { type: 'string', description: 'compositions/<name>.tsx' },
    take: { ...take, description: 'One recorded stretch, with points starting at from. A move to the exclusive end sets the approach only.' },
    targets: {
      type: 'array',
      minItems: 1,
      description: 'Each attribute once. Use the same take for all targets.',
      items: {
        type: 'object',
        required: ['element', 'attr', 'channel'],
        additionalProperties: false,
        properties: {
          element: { type: 'string', description: 'The element id or its path of ids joined with /.' },
          attr: { type: 'string', description: 'An existing numeric attribute, such as x.' },
          ...mapping,
        },
      },
    },
  },
} as const;
