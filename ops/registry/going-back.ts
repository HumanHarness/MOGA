// What a person goes back from: what undo and redo would do now, and files changed outside MOGA that do not parse. Part
// of the operation registry (DP6): ops/registry.ts lists these after undo and redo.
import { undoState } from '../history.ts';
import { restoreWhole } from '../history-whole.ts';
import { rpcOperation, type Operation } from '../operation.ts';

export const GOING_BACK_OPERATIONS: Operation[] = [
  {
    name: 'undo_state',
    fr: 'FR1',
    description:
      'What undo would take back and what redo would put back now (their messages), or null. Files changed outside MOGA since the last change are what undo takes back first, and leave nothing to redo.',
    input: { type: 'object', properties: {} },
    run: (ctx) => undoState(ctx.project),
  },
  rpcOperation('restore_whole', {
    fr: 'FR1',
    description:
      'Give files that were changed outside MOGA and do not parse their last version that does. Only these files change: others from the same commit stay. A file that parses again, or never did, is left as it is. Returns the files that went back. Recorded as a commit, so undo takes it back.',
    mutates: true,
    positional: ['files'],
    run: (ctx, i) => ({ files: restoreWhole(ctx.project, i.files) }),
  }),
];
