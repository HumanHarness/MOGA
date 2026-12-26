// Model-checks the live sync models with TLC, once per config, and compares each
// result with what the config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

/** What each config gives on the code as it is at the sync commit (see .agents/skills/verify-live-sync). */
const EXPECT = {
  // the code: the room answers one message at a time (RoomCore.receive, Room.webSocketMessage), copies have ids and
  // number their changes, the room keeps the last number per id; three copies, any order of edits, sends, answers, a
  // dropped socket (what it carried may still arrive) and its hello: every copy ends agreeing with the room (Agree), no
  // change made here is overwritten nor kept once applied (Kept), none is applied twice (Once)
  Room: 'pass',
  // before: a change with media took its revision after awaiting bytes(), and a later change could go first
  Before: 'Agree violated',
  // before: a copy was named by its socket, and a dropped socket's change on its way was forgotten on hello
  Reconnect: 'Kept or Once violated',
  // the device limit: two devices may edit at once, a third opens the project and joins as a reader (it views and takes
  // notes) until one leaves (its socket drops) and it edits in its place; never more than two edit, a reader never
  // changes the project, and every other rule still holds
  Devices: 'pass',
  // a reader whose edits went to the room (no claims check, no filter in flush or the room) changes the project
  ReadOpen: 'ReadersChangeNothing violated',
  // a room that lets every hello in goes past the plan's limit
  NoLimit: 'DeviceLimit violated',
  // the room fails once while handling a change (bytes() or its write threw): it puts its files back and answers
  // "retry", and the copy says hello again; every rule still holds, the room's memory is its storage (InStorage), and
  // no copy waits for good (Answered)
  Fails: 'pass',
  // a room that fails with no answer at all: the copy's watchdog says hello again, but an undo of the change it waited
  // on, made meanwhile, goes over another copy's later value. Why the room answers "retry" and does not rely on it
  Silent: 'Kept violated',
  // before: the room kept the failed change in memory, unnumbered and unsent, so copies that joined after saw it and
  // those before did not, and a restart lost it
  Ghost: 'Agree or InStorage violated',
  // two drops in a row while a change is on its way (the first hello's answer lost too): the copy still knows the room
  // never applied it, since the answer says the last number applied, not the fence
  TwoDrops: 'pass',
  // before: the answer said the fence the first hello raised, so the copy took its change as applied and never sent it
  // (its link then also no longer knows what it has on its way: whichever TLC finds first)
  FencedLast: 'Kept or Knows violated',
  // a room that answers nothing, with no watchdog on the copy: it waits for good, and its edits never leave it
  NoWatchdog: 'Answered violated',
  // a copy's process ends with a change on its way (a phone's system kills the app) and starts again from what it kept:
  // its id, last number and that change, written before it was sent, and what it agreed with the room, written a moment
  // after, so maybe an older revision. It comes back as the same copy with the change unsure, as after a drop: every
  // rule holds, Knows too
  Quit: 'pass',
  // ...and a quit, then a drop (or two quits), with two copies
  QuitTwice: 'pass',
  // before: it came back under a new id with nothing on its way, so the room never fenced the old id's numbers and the
  // change still on the wire landed after the copy had measured it again (Knows is left out: it breaks at once)
  Forget: 'Once or Kept violated',
  // the folder's watcher may drop any of an edit's events (a Mac's FSEvents in a burst, an edit outside MOGA): the
  // code looks at every synced file's stamp before it sends, every LOOK_MS, and before what the room sends is
  // measured against what changed here (ops/live-stamps.ts), so no edit is written over and every one arrives
  // (Converge, under fairness)
  DeafFull: 'pass',
  // ...also across a copy that quits and starts again (it compares every file with what it agreed), and a room that
  // fails and answers "retry"
  DeafQuit: 'pass',
  DeafFail: 'pass',
  // before: only a file's own event marked it changed, so an unreported edit was written over by the room's next one
  Deaf: 'Kept violated',
  // #1058: the stamps looked at only before a send, after something else was heard: the room's change, heard first,
  // still wrote over the edit...
  DeafSend: 'Kept violated',
  // ...and an edit whose every event was dropped waited for good (nothing else heard, nothing sent)
  DeafLate: 'temporal violated',
  // #2042: the room's fence for a copy's id passes its own numbers (another process as the same copy, a kept record
  // behind): the room answers a change at or below it ("ignored") and a hello's answer says it, so the copy numbers
  // past it and sends again at once; every rule holds, and no copy waits on the watchdog (NoWait)
  Twin: 'pass',
  TwinShared: 'Kept or Knows violated',
  // before: the room answered nothing, and the copy waited ANSWER_MS (a minute) for the watchdog
  TwinSilent: 'NoWait violated',
};

// ops/history.ts after delivery. The room's wire protocol is checked separately above.
const UNDO = {
  // Both stacks must offer exactly the newest step and fields that survive every subsequent peer edit.
  Undo: 'pass',
  // Before #1558: applying the inverse patch over a newer value can replace a collaborator's edit.
  UndoOverwrite: 'Exact violated',
  // Checking only today's value still allows a peer change away and back to be undone.
  UndoValueOnly: 'Exact violated',
  // Reachability witness: at least one partial undo crosses the stacks and is actually redone.
  UndoWitness: 'NoPartialRoundTrip violated',
};

// Private saves race both live changes and other private saves. Force bypasses only the base check.
const SAVE = {
  Save: 'pass',
  SaveRequireNew: 'AcceptValid violated', // Legacy JSON still accepts a save from 0.3.
  SaveBefore: 'Compatible violated', // A conversion in the room leaves the snapshot base unchanged.
  SaveEarly: 'Compatible violated', // The conversion lands after preflight but before promotion.
  SaveLiveOnly: 'Compatible violated', // The latest snapshot has sources the room lacks.
  SaveForce: 'Compatible violated', // A stale forced save ignores support for the new snapshot.
};

// #1592. Concurrent first additions and removals must preserve the other copy's independent changes.
const COLLECTIONS = {
  Collections: 'pass',
  WholeThread: 'Kept violated', // First replies overwrite each other on a note with no thread.
  WholeTags: 'Kept violated', // A tag change writes back an older set of tags.
  WholeNames: 'Kept violated', // Two devices each make a library folder: the later list replaces the other's.
  WholeTable: 'Kept violated', // Two devices each bring in the project's first file: one loses its id.
  WholeLocale: 'Kept violated', // Both copies created the same locale file with different keys.
  StaleCollection: 'Agree violated', // The room publishes the sender's original value after merging.
};

// #1593. The inverse has left its copy. Explicit writes race it on the way to the room.
const REVERSAL = {
  Reversal: 'pass',
  ReversalBefore: 'Preserved violated', // A late inverse is applied like an explicit edit.
  ReversalValue: 'Preserved violated', // Comparing values misses a write of the same value.
  ReversalTail: 'Preserved violated', // A partial log is taken as proof that a field is unchanged.
  ReversalBatch: 'Preserved violated', // One conflict drops independent inverse fields.
  ReversalMixed: 'Preserved violated', // Expiry drops explicit edits sent with an inverse.
  ReversalWitness: 'NoPartialABA violated', // Both intervening writes and the surviving inverse actually ran.
};

// #1619. Crash between file replacements or after recording the inverse, and lose its reply.
const MULTI_FILE = {
  MultiFile: 'pass',
  MultiForget: 'Atomic violated', // A partial inverse becomes an outside edit.
  MultiBlind: 'Atomic violated', // Recovery writes over another editor's post-crash changes.
  MultiDuplicate: 'Once violated', // Restart has forgotten an accepted sequence number.
  MultiWitness: 'NoLostAnswer violated', // A peer write, lost reply, replay and fresh join all ran.
};

// #2048. A copy away for long: its link paused and started again, or its process ended; the room's log and its record
// of the copy let go meanwhile.
const LONG_AWAY = {
  LongAway: 'pass',
  LongAwayPause: 'NoSilentLoss violated', // Before: a paused link took its stamps again on start, missing its edits.
  LongAwayForgot: 'NoReplay violated', // Before: a forgotten copy heard 0 applied and sent a landed change again.
  LongAwayGuess: 'NoReplay violated', // Sending it again when the room's value is the agreed one: a write set it back.
  LongAwayLost: 'NoReplay violated', // Before: after a lost forgot answer the room kept 0 applied, and said so again.
  LongAwayGone: 'NoSilentLoss violated', // Before: a change on its way to what was deleted meanwhile was gone unsaid.
  LongAwayWitness: 'NoAside violated', // Reachability: the room forgot the copy and it kept its change aside.
};

// #2046. One file changed by one operation, stopped by a process exit, a full disk or a power cut, then synced.
const CRASH_WRITE = {
  CrashWrite: 'pass', // The code: body stored first and flushed before the rename, file and folder flushed, put back by a rename on failure, sync holds what is not whole.
  CrashExit: 'pass', // Beside-and-rename writes with the process ending only: nothing is cut, even without the rest.
  CrashInPlace: 'WholeFile violated', // Before: writeJSON in place, cut by a full disk, left half an asset.
  CrashSendHalf: 'WholeRoom violated', // Before: that half file was sent to the room as its text.
  CrashNoFlush: 'CommitOnDisk violated', // Before: no fsync of the file, so a power cut left a commit naming a body not on disk.
  CrashSendEmpty: 'WholeRoom violated', // Before: the empty file a power cut leaves was sent (an empty TSX: every element removed).
  CrashFailedKept: 'FailedIsNothing violated', // Before: a full disk after the rename answered an error, and the change stayed.
  CrashPutBackWrite: 'FailedIsNothing violated', // Before: a failed commit put the file back by writing it again, which the full disk refused too.
  CrashTempNoSync: 'WholeFile violated', // Before: the body was flushed only at the commit, so a power cut after the rename left it empty.
};

// #2051. What a copy says of its own changes: never synced unless the room has everything and said so.
const STATUS = {
  Status: 'pass', // The code: unconfirmed and pending are said before synced.
  StatusBefore: 'Honest violated', // Before: the rail said synced whenever the link was live with no media moving.
  StatusRestartBefore: 'Honest violated', // Before: after a restart nothing measured counted as written, so an edit made before it was not said.
  StatusReadBefore: 'Honest violated', // Before: a send cleared every write seen up to it, so an edit between its read and the send was not said.
};

// #2042. A member let go of an organization while their copy is open, then added back: the copy turned away says hello
// again, and a change on its way when it was turned away stays unsure, so it lands once.
const REJOIN = {
  Rejoin: 'pass', // The code: a refused copy asks again (backoff, 重新连接), its change on its way kept unsure.
  RejoinBefore: 'temporal violated', // Before: nothing moved the link out of error; only a restart reconnected.
  RejoinForget: 'NoReplay violated', // Before: the refusal forgot the change on its way, sent again over a later edit.
  RejoinWitness: 'NoUnsureRefused violated', // Reachability: turned away holding a change the room had applied.
};

const models = [
  {
    module: 'Upgrade',
    expect: {
      Upgrade: 'pass',
      UpgradeSockets: 'Safe violated',
      UpgradeLog: 'Safe violated',
      UpgradeLegacy: 'Safe violated',
      UpgradeStranded: 'Served violated', // Before (#2642): a 0.3.0 copy behind the room was refused, with no version to update to.
      UpgradeSeat: 'Free violated',
      UpgradeOverwrite: 'Safe violated',
    },
  },
  {
    module: 'StreamFetch',
    expect: {
      StreamFetch: 'pass',
      StreamUnlink: 'Atomic violated',
      StreamDirect: 'Atomic violated',
      StreamUnchecked: 'Verified violated',
      StreamLate: 'Stopped violated',
      StreamLeak: 'Released violated',
      StreamDuplicate: 'Once violated',
    },
  },
  { module: 'Room', expect: EXPECT },
  { module: 'Session', expect: { Session: 'pass', SessionRetry: 'Legal violated', SessionLeak: 'Takeover violated' } },
  { module: 'LongAway', expect: LONG_AWAY },
  { module: 'Status', expect: STATUS },
  { module: 'Rejoin', expect: REJOIN },
  { module: 'MultiFile', expect: MULTI_FILE },
  { module: 'CrashWrite', expect: CRASH_WRITE },
  {
    module: 'Ownership',
    expect: {
      Ownership: 'pass',
      OwnershipClock: 'NoStaleWrite violated',
      OwnershipOutside: 'NoStaleWrite violated',
      OwnershipSilent: 'Review violated',
      OwnershipTruncate: 'NoStaleWrite violated',
      OwnershipIgnore: 'NoStaleWrite violated',
      OwnershipAside: 'Personal violated',
    },
  },
  { module: 'Fence', expect: { Fence: 'pass', FenceClock: 'Safe violated', FenceMemory: 'Review violated' } },
  { module: 'Wake', expect: { Wake: 'pass', WakeBefore: 'Own violated', WakeReplay: 'Own violated', WakeDrop: 'Kept violated' } },
  // another program writes a file between the steps in which a copy takes the room's change (#2962, sync.md#late)
  { module: 'Late', expect: { Late: 'pass', LateBefore: 'Kept violated', LateStamp: 'Noticed violated', LateWitness: 'NoLate violated' } },
  // copies of one project in two formats (sync.md#formats): 2.0 where nobody converted it yet, 3.0 where one did
  { module: 'Formats', expect: { Formats: 'pass', FormatsTake: 'Lands violated', FormatsRev: 'Lands violated', FormatsLevel: 'Lands violated' } },
  {
    module: 'Busy',
    expect: {
      Busy: 'pass',
      BusyEnglish: 'Actionable violated',
      BusyStorm: 'Calm violated',
      BusyManual: 'temporal violated', // Before (#2642): only the person's press asked the room again.
      BusyUnnamed: 'Itself violated', // Before (#2642): 0.3.0's own dead socket turned it away.
    },
  },
  { module: 'Undo', expect: UNDO },
  { module: 'Save', expect: SAVE },
  { module: 'Collections', expect: COLLECTIONS },
  { module: 'Reversal', expect: REVERSAL },
  {
    module: 'BranchPins',
    expect: {
      BranchPins: 'pass',
      PinsLatest: 'Exact violated',
      PinsPartial: 'ReadyOnly violated',
      PinsOrder: 'Exact violated',
      PinsWitness: 'NoReplay violated',
    },
  },
];

// The expensive Room configs dominate the full run. Each still has its own TLC
// invocation, worker policy and state space. New configs stay in the default group.
function groupOf(config) {
  if (config === 'DeafFull') return 'watcher';
  if (['Fails', 'TwoDrops', 'DeafQuit', 'DeafFail'].includes(config)) return 'failures';
  return 'remaining';
}

const args = process.argv.slice(2);
const list = args[0] === '--list';
if (list) args.shift();
const [group] = args;
const selected = models
  .map(({ module, expect }) => ({
    module,
    // a group, or one model's configs by its module's name (node formal/sync/check.mjs LongAway)
    expect: Object.fromEntries(Object.entries(expect).filter(([cfg]) => group === undefined || group === module || groupOf(cfg) === group)),
  }))
  .filter(({ expect }) => Object.keys(expect).length);
if (args.length > 1 || !selected.length) throw new Error('Unknown sync check group: ' + args.join(' '));
if (list) console.log(JSON.stringify(selected));
else {
  const [first, ...more] = selected;
  check(here, first.module, first.expect, more);
}
