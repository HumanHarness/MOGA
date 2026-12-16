// Model-checks formal/opfs/OpfsMirror.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

/** What each config gives on the code as it is at the sync commit (see .agents/skills/verify-opfs-mirror). */
const EXPECT = {
  // the code: operations refuse a deleted project (moga.ts), the mirror removes a gone folder first (store.ts
  // flushOnce), and boot gives the start project its moga.json again (store.ts boot): both rules hold
  OpfsMirror: 'pass',
  // the code before those three (894f7cd): a write after the start project is deleted brings its folder back without
  // moga.json, and every start fails
  Before: 'AlwaysStarts or NoFolderWithoutJson violated',
  // the two fixes at the source alone, no repair at boot: no folder without moga.json, ever
  NoRepair: 'pass',
  // refusing writes alone is not enough: the mirror could remove moga.json before its folder
  GuardOnly: 'NoFolderWithoutJson violated',
  // the boot repair alone: every start works, though a folder without moga.json can still be written
  RepairOnly: 'pass',
};

check(here, 'OpfsMirror', EXPECT, [
  {
    module: 'TabRecovery',
    expect: {
      TabRecovery: 'pass',
      DropFull: 'Recoverable violated',
      MergeAccount: 'WholeSession violated',
      ReuseSocket: 'OnlyEditor violated',
      IgnoreReader: 'OnlyEditor violated',
    },
  },
]);
