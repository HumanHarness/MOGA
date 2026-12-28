// Model-checks formal/opfs/OpfsMirror.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

/** What each config gives on the code as it is at the sync commit (see .agents/skills/verify-opfs-mirror). */
const EXPECT = {
  // the code: operations refuse a deleted project (moga.ts), the mirror removes a gone folder first (store.ts
  // mirrorPaths), and boot gives the start project its moga.json again (store.ts boot): both rules hold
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
  // an export going on in a deleted project (#3047): its file brings the folder back, without moga.json
  MadeHeld: 'StaysDeleted or NoFolderWithoutJson violated',
  // the same with nothing of it open just then, between two of its parts (#3089)
  MadeBetween: 'StaysDeleted or NoFolderWithoutJson violated',
  // a folder deleted and made again before the mirror (#3052): what the first one held stays in storage
  MadeAgain: 'SameAsMemory violated',
};

check(here, 'OpfsMirror', EXPECT, [
  {
    module: 'ProjectMirror',
    expect: {
      ProjectMirror: 'pass',
      EmptyReceipt: 'BackgroundDurable violated',
      SerialMirror: 'CanStart violated',
      GlobalReceipt: 'Independent violated',
      ExpiredReceipt: 'FreshWait violated',
      EarlyUnlock: 'LockHeld violated',
      Overtake: 'Latest violated',
    },
  },
  {
    module: 'Acknowledgement',
    expect: { Acknowledgement: 'pass', EarlyReply: 'Durable violated', SilentWriter: 'Durable violated' },
  },
  {
    module: 'LazyRead',
    expect: {
      LazyRead: 'pass',
      LazyBefore: 'DeletedStaysGone violated',
      LazyFileOnly: 'DeletedStaysGone violated',
      LazyUnlocked: 'DeletedStaysGone violated',
    },
  },
  {
    // #2046: two tabs change one value while storage refuses one tab's write; the newer edit wins
    module: 'TabEdits',
    expect: {
      TabEdits: 'pass',
      TabEditsLast: 'Newest violated', // the code before: whichever tab stores last
      TabEditsFile: 'Newest violated', // one time for a file: a new edit of one value takes an old one of another along
    },
  },
  {
    // #3068: two idle tabs that told each other of the stamp each take leaves
    module: 'TabNews',
    expect: { TabNews: 'pass', TabNewsStamp: 'temporal violated' },
  },
  {
    // #3080: another tab's files come in while an edit is made; counted as the edit's own, it is never confirmed
    module: 'TabReceipt',
    expect: { TabReceipt: 'pass', TabReceiptTaken: 'temporal violated' },
  },
  {
    // #3096: storage refuses a file new to it, or the tab ends while it is written: the empty file made first
    module: 'RefusedWrite',
    expect: {
      RefusedWrite: 'pass',
      RefusedLeft: 'Whole violated', // the code before: the next try took the empty file for another tab's
      RefusedEnds: 'Whole violated', // removed when refused, while one a tab ended on is still read as another tab's
    },
  },
  {
    // #3066: a tab replaces a large file another tab reads through a handle
    module: 'LetGo',
    expect: {
      LetGo: 'pass',
      LetGoUnasked: 'temporal violated', // the code before: refused for as long as the other tab is open
      LetGoTold: 'temporal violated', // taken up again only when told: never, when the asking tab closed first
      LetGoSkipped: 'temporal violated', // left as it was while its folder had something to mirror (pendingChange before)
      LetGoAtOnce: 'temporal violated', // without waiting for the lock: held again before the other could replace it
    },
  },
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
  {
    // #2046: storage that refuses writes, is emptied under an open tab or between visits, or is full at the first start
    module: 'StorageLoss',
    expect: {
      // the code (web/src/local-copy.ts): start in memory, say what is not stored, ask before closing, write again what
      // storage lost, say at the next start what it cleared; an idle tab looks every few seconds and writes it back
      StorageLoss: 'pass',
      // before (abce463bb): an idle tab looks only on an edit, the foreground or another tab's word, so storage emptied
      // under a tab that writes nothing is never written back while it stays open
      StorageIdle: 'temporal violated',
      // before (ec45ce24c): a tab closed with an edit not yet (or never) stored loses it and nothing said so
      StorageSilent: 'NoSilentLoss violated',
      // before: no room for the tab's folder at the first start, and the tab does not start
      StorageNoStart: 'AlwaysStarts violated',
      // before: storage emptied under the open tab is written again only file by file, as files change
      StorageEvict: 'Recoverable violated',
      // before: a write storage refused went to the console only
      StorageQuiet: 'SaysUnsaved violated',
    },
  },
  {
    // #2046: storage emptied under two open tabs; one writes its memory back first
    module: 'StorageTabs',
    expect: {
      // the code (web/src/storage-loss.ts): a generation in the mirror's own file, told to the other tabs, and a new
      // one written over a third tab's fresh start
      StorageTabs: 'pass',
      // before: the mirror's own file being there is all a tab checks; the tab that holds a project the first did
      // not finds it there and never writes that project back
      StorageTabsExists: 'NoSilentLoss violated',
      // a generation not told to the other tabs: one with nothing to write closes without looking
      StorageTabsUntold: 'NoSilentLoss violated',
      // before: a tab that writes its memory over a third tab's fresh start keeps that start generation and tells
      // nobody; the other tab, with the same old generation, sees restarted too and writes its files over the first's
      StorageTabsAdopt: 'NoOverwrite violated',
      // storage full at both tabs' starts (no generation): the first to write one once storage has room writes a first
      // generation and tells; the code takes it, and merges onto a repair one
      StorageTabsFull: 'pass',
      // before (b140cb82f): the other tab reads that first generation as a fresh start and writes its older copies
      // over the first tab's edit
      StorageTabsFullRestart: 'NoOverwrite violated',
      // storage full at both starts, then emptied, and a third tab starts afresh on it: its start generation (written
      // only by a start that read storage empty) is a fresh start to a tab with none, which writes its memory over it
      StorageTabsFullFresh: 'pass',
      // before (6aa2bcb54): that first generation was a start one too, so a tab with none took every start one, the
      // third tab's fresh start with them, and never wrote back the project only it holds
      StorageTabsFullStart: 'NoSilentLoss violated',
    },
  },
]);
