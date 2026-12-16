// Model-checks formal/move/Move.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#project-rooms is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: the move runs in the room's turn and says where it is going first; cut off anywhere, tried again or
  // deleted after, every chunk in use stays held, a move done is counted in the new space alone, a deleted one in none
  Move: 'pass',
  // a copy's message or a deletion between the move's steps: a file linked in the old space after it was copied or let
  // go, or the new space taking the project after the deletion let go of it
  NoTurn: 'Held or Counted or NoLeak violated',
  // a move cut off after copying (or before letting go), then the project deleted: the other space keeps what it held
  NoIntent: 'NoLeak violated',
  // a save that read the old space links its chunks there after the move let go of it, or after the deletion did
  NoSaveTurn: 'Counted or NoLeak violated',
};

check(here, 'Move', EXPECT, [
  {
    module: 'Transfer',
    expect: {
      Transfer: 'pass',
      OldOwner: 'Authorized violated',
      OldRoom: 'NoRollback violated',
      OldLatest: 'NoRollback violated',
      OldLink: 'CurrentLink violated',
      OldJoin: 'CurrentMember violated',
    },
  },
]);
