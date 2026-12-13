// Version operations, listed alongside history and snapshot in ops/registry.ts.
import type { Operation } from '../operation.ts';
import * as history from '../history.ts';
import { editDirection, listDirections } from '../directions.ts';
import { mayWrite } from '../live-sync.ts';

const path = {
  type: 'string',
  pattern: '^compositions/(?!.*\\.graph\\.json$)(?:(?!\\.{1,2}/)[^/\\\\\\x00]+/)*[^/\\\\\\x00]+\\.(json|tsx)$',
  description: 'Tracked composition file from history, e.g. compositions/teaser.json.',
};
const direction = { type: 'string', pattern: '^\\S(?:.*\\S)?$', description: 'A direction name unique to this composition, e.g. Slow reveal.' };
const commit = { type: 'string', minLength: 1, description: 'Full commit id from history or snapshot containing this composition.' };
const feedback_id = { type: 'string', minLength: 1, description: 'Optional id of existing feedback on this composition about this version.' };
const exact = { type: 'object', additionalProperties: false } as const;
const target = { path, direction, commit };
const required = ['path', 'direction', 'commit'];

export const VERSION_OPERATIONS: Operation[] = [
  {
    name: 'undo_state',
    fr: 'FR1',
    description:
      'What undo would take back and what redo would put back now (their messages), or null. Files changed outside MOGA since the last change are what undo takes back first, and leave nothing to redo.',
    input: { type: 'object', properties: {} },
    run: (ctx) => history.undoState(ctx.project),
  },
  {
    name: 'fork_direction',
    fr: 'FR1',
    writes: true,
    description:
      'Start one creative direction at a recorded composition version. Call again with another name and the same commit for an independent alternative. Returns its base, head and versions. Keeps local references only. To edit, restore just this path at its head, edit normally, then save_direction.',
    input: {
      ...exact,
      required: [...required, 'intent'],
      properties: {
        ...target,
        intent: { type: 'string', pattern: '\\S', description: 'The idea to try in this direction.' },
        source: { ...direction, description: 'Optional parent direction that retains this commit, even if it has moved on.' },
      },
    },
    run: ({ project }, i) => {
      mayWrite(project);
      return editDirection(project, { action: 'fork', path: i.path, direction: i.direction, commit: i.commit, intent: i.intent, source: i.source });
    },
  },
  {
    name: 'save_direction',
    fr: 'FR1',
    writes: true,
    description:
      'Retain a recorded version and optional feedback in one direction. Returns its new head and retained versions. Refuses a stale expected head. Leaves working files, other directions and the chosen version untouched.',
    input: {
      ...exact,
      required: [...required, 'expected'],
      properties: { ...target, expected: { ...commit, description: 'Current head of this direction from list_directions.' }, feedback_id },
    },
    run: ({ project }, i) => {
      mayWrite(project);
      return editDirection(project, {
        action: 'save',
        path: i.path,
        direction: i.direction,
        commit: i.commit,
        expected: i.expected,
        feedback_id: i.feedback_id,
      });
    },
  },
  {
    name: 'choose_direction',
    fr: 'FR1',
    writes: true,
    idempotent: true,
    description:
      'Remember and return the exact version the person chose from this direction. Replaces the choice for this composition only. Leaves every option available for further work. Writes no taste marks. Use restore with paths to apply it separately.',
    input: { ...exact, required, properties: { ...target, feedback_id } },
    run: ({ project }, i) => {
      mayWrite(project);
      return editDirection(project, { action: 'choose', path: i.path, direction: i.direction, commit: i.commit, feedback_id: i.feedback_id });
    },
  },
  {
    name: 'list_directions',
    fr: 'FR1',
    description:
      'List the local creative directions for one composition with intent, source, base, head, retained commits, feedback and exact choice. Use commit ids with history or diff. Read-only.',
    input: { ...exact, required: ['path'], properties: { path } },
    positional: ['path'],
    run: ({ project }, i) => listDirections(project, i.path),
  },
];
