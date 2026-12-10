import { timeFields } from './timeline-rpc.ts';

export const exampleInputs = {
  mark_example: {
    type: 'object',
    required: ['verdict', 'scope'],
    properties: {
      verdict: { enum: ['good', 'bad'] },
      scope: { enum: ['composition', 'range', 'frame', 'track', 'element', 'asset', 'reference'] },
      composition: timeFields.composition,
      asset: timeFields.asset,
      reference: timeFields.reference,
      track: { type: 'string' },
      element: { type: 'string', description: 'With scope element: the element or nested composition judged' },
      t: timeFields.t,
      from: timeFields.t,
      to: timeFields.t,
      region: {
        type: 'object',
        required: ['x', 'y', 'w', 'h'],
        properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number', exclusiveMinimum: 0 }, h: { type: 'number', exclusiveMinimum: 0 } },
        description: 'The circled part of the frame, in composition pixels (a reference: in its own pixels)',
      },
      elements: { type: 'array', items: { type: 'string' }, description: 'Elements inside the region' },
      note: { type: 'string', minLength: 1, description: 'What is good or bad about it, in a sentence' },
      mentions: { type: 'array', items: { type: 'string' }, description: 'Who it is addressed to; @names in the note are added' },
      held: { type: 'boolean', description: "A person's mark kept for a batch: no agent sees it until hand_feedback" },
      refines: { type: 'string', description: 'The id of a vaguer note or example this one makes precise (an agent naming the asset a person meant)' },
      author: { type: 'string', default: 'human' },
      still: { type: 'boolean', default: true, description: 'Render the judged frame next to the example' },
      clip: {
        type: 'boolean',
        description:
          'Keep the judged stretch as a small MP4 and a strip of frames (good or bad), rendered after the mark is saved. Default: on for a stretch (not a single frame) whenever still is on',
      },
    },
  },
  remove_example: { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'Example id (search kind example)' } } },
} as const;

/** The target Library.make needs to resolve each kind of judgement. */
export type MarkTarget =
  | { scope: 'asset'; asset: string; composition?: never; reference?: never }
  | { scope: 'reference'; reference: string; composition?: never; asset?: never }
  | ({ composition: string; asset?: never; reference?: never } & (
      | { scope: 'frame' | 'range' | 'composition' }
      | { scope: 'element'; element: string }
      | { scope: 'track'; track: string }
    ));
