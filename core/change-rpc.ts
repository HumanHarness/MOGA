export const changeInputs = {
  changes: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'Commit to start from' },
      to: { type: 'string', description: 'Commit to end at (default: now)' },
      commit: { type: 'string', description: 'One commit alone' },
      plays: {
        type: 'boolean',
        description:
          'Also say where each unit plays differently (plays: stretches of seconds on the clock both versions play on, each added, removed or changed); empty when it plays the same',
      },
    },
  },
  pending_changes: {
    type: 'object',
    properties: {
      limit: { type: 'integer', minimum: 1, default: 20, description: 'Most batches to return' },
      all: { type: 'boolean', description: 'Also list batches already decided' },
    },
  },
  review_change: {
    type: 'object',
    required: ['decision'],
    properties: {
      from: { type: 'string' },
      to: { type: 'string' },
      commit: { type: 'string' },
      units: { type: 'array', items: { type: 'string' }, description: 'Unit ids from history (c:teaser/endcard/logo); default every unit' },
      decision: { enum: ['accept', 'rollback'] },
      feedback: { type: 'string', description: 'Why it is taken back, for the agent (rollback only)' },
      tune: {
        type: 'array',
        description:
          "accept only: values the person tuned before keeping it, each a path inside a field the unit changed (/elements/logo/props/fontSize) and its value. Written as one commit; where it differs from the agent's value it is told to the agent: on the thread of the feedback the element answered, or else as a resolved note on the element",
        items: {
          type: 'object',
          required: ['unit', 'path', 'value'],
          properties: { unit: { type: 'string' }, path: { type: 'string' }, value: {} },
        },
      },
      clip: { type: 'boolean', default: true, description: 'Keep a short clip of a kept change with the feedback it answers' },
      force: { type: 'boolean', default: false, description: 'rollback only: also write back the fields a later edit changed again (conflicts)' },
    },
  },
} as const;

export type ChangeRange = { commit: string; from?: never; to?: never } | { from: string; to?: string; commit?: never };
export type ReviewDecision = { decision: 'accept'; feedback?: never; force?: never } | { decision: 'rollback'; tune?: never; clip?: never };
