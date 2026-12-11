// The timeline's operations (docs/decisions/timeline.md §5): their inputs as JSON Schemas, shared by the registry
// (ops/registry/timeline-edit.ts), the CLI, MCP and the Studio's typed Hono client (core/operation-rpc.ts rpcInputs).
// Every one takes the composition and base, the version the gesture started from (timeline.md §6): when another device
// or an agent changed what it reads since, it is refused instead of writing over that.
import { timeFields } from './timeline-rpc.ts';

/** A signed amount of time: seconds (-0.5), frames ("-12f") or beats ("2b"). */
const shift = {
  type: ['number', 'string'],
  pattern: '^\\s*-?\\d+(\\.\\d+)?\\s*[fbs]?\\s*$',
  description: 'How far, later (positive) or earlier (negative): seconds (-0.5), frames ("-12f") or beats ("2b", needs meta.bpm). Snapped to a whole frame.',
} as const;

export const editFields = {
  composition: timeFields.composition,
  base: {
    type: 'string',
    description:
      'The version (a commit id, from history) the change was worked out on: if another device or an agent has changed what it reads since, it is refused and nothing is written. Leave it out to change the composition as it is now.',
  },
  elements: {
    type: 'array',
    items: { type: 'string' },
    minItems: 1,
    description: 'Element ids or names',
  },
} as const;

export const timelineEditInputs = {
  trim_elements: {
    type: 'object',
    required: ['composition', 'elements', 'edge'],
    properties: {
      ...editFields,
      edge: {
        enum: ['head', 'tail'],
        description:
          'Which end moves. head: where it starts, and what it shows from (in, for a video, sound or nested composition) moves with it, so what was on screen stays at its time; its keyframes stay at their times too. tail: where it ends.',
      },
      by: shift,
      to: {
        ...timeFields.time,
        description: 'Instead of by: the composition time that edge goes to (seconds, "80f" or "4b")',
      },
      ripple: {
        type: 'boolean',
        description:
          'Track compositions only, one element: what comes after it on every track that syncs (and its own) moves by as much, so no gap opens and nothing is covered. A head trim then keeps where the element starts and moves its end.',
      },
    },
  },
} as const;

/** An element's window after a timeline operation, in seconds of the composition (in: seconds of its source). */
export type TimedElement = {
  element: string;
  start: number;
  end: number;
  in?: number;
};

export type TimelineEditResults = {
  trim_elements: { elements: TimedElement[]; moved?: TimedElement[] };
};
