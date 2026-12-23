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

export type RestoreTarget = { paths?: string[]; composition?: never; element?: never } | { paths?: never; composition: string; element: string };

export const historyInputs = {
  history: {
    type: 'object',
    properties: {
      commit: { type: 'string', description: 'A commit id: what it changed, or with path that file as it was then' },
      from: { type: 'string', description: 'With to: what changed over that stretch of commits' },
      to: { type: 'string', description: 'Default: now' },
      path: { type: 'string', description: 'A project file such as compositions/teaser.tsx or assets/botCard.json' },
      composition: { type: 'string', description: 'Only the commits that changed this composition' },
      element: { type: 'string', description: "With composition: only the commits that changed this element (a component layer's code too)" },
      snapshots: { type: 'boolean', default: false },
      pending: { type: 'boolean', description: 'What agents changed that no one has looked at yet' },
      all: { type: 'boolean', description: 'With pending: batches already decided too' },
      before: { type: 'string', description: 'List older versions, excluding this commit id' },
      query: { type: 'string', description: 'Filter versions by id, message, snapshot name, operation or ISO date' },
      limit: { type: 'integer', minimum: 1, default: 50 },
    },
  },
  restore: {
    type: 'object',
    required: ['commit'],
    properties: {
      commit: { type: 'string' },
      before: { type: 'boolean', default: false },
      paths: { type: 'array', items: { type: 'string' } },
      composition: { type: 'string', description: 'With element: the composition it is in' },
      element: { type: 'string', description: 'With composition: only this element goes back' },
    },
  },
  revert: {
    type: 'object',
    required: ['commit'],
    properties: { commit: { type: 'string', description: 'The commit to take back (history lists them)' } },
  },
  restore_whole: {
    type: 'object',
    required: ['files'],
    properties: { files: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Files in the project, e.g. compositions/teaser.tsx' } },
  },
  snapshot: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string', minLength: 1, maxLength: 80, description: 'What to call this version' } },
  },
} as const;
