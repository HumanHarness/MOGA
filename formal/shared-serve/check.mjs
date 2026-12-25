// Model-checks formal/shared-serve with TLC, once per config, and compares each result with what the config is expected
// to give (formal/tlc.mjs runs it). docs/decisions/shared-serve.md is the design; test/shared-serve-monkey.test.ts walks
// the same actions at random. The models stand for what is not built yet, and name the code that does the same work today.
// - Serve.tla: one shared `moga serve` that every agent's `moga mcp` forwards to: started by two at once, dying with
//   calls in it, started again (mcp/forward.ts, mcp/door.ts, mcp/server.ts).
// - Leave.tla: that serve found by its file, started when none lives, and leaving when nobody uses it
//   (ops/shared-serve.ts, server/shared-serve.ts, cli/serve.ts).
// - Tray.tla: the app without a window: it stays for its exports and for what the serve is used for, and ends after
//   (studio/features/last-window.ts).
// - PutBack.tla: an operation whose serve dies between its writes, put back before its call is made again
//   (ops/history-note.ts).
// - Watch.tla: a project file written without MOGA, and what the serve makes of it. Today server/http.ts (/api/events),
//   ops/live-stamps.ts and ops/history.ts (around, settle) each look their own way.
// TLC takes what the machine gives it; to hold it down, JAVA_TOOL_OPTIONS="-Xmx1g -XX:ActiveProcessorCount=2".
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const SERVE = {
  // the design
  Serve: 'pass',
  // a serve started without the lock (Leave.tla is how the lock is taken and given up)
  TwoServes: 'OneServe violated',
  // a call sent again after a loss and made again: the history does not know it was made
  SentAgain: 'AppliedOnce violated',
  // the answer sent before the commit: the serve dies between them and the agent was told of an edit that is not there
  AnswerFirst: 'Truthful violated',
  // one current project for every connection: one agent's switch moves the other
  OneProject: 'OwnProject or RightProject violated',
  // a call made on the connection's project at the moment the serve gets to it, not the one it was sent for
  ByCurrent: 'RightProject violated',
};

const WATCH = {
  // the design
  Watch: 'pass',
  // only what the system tells is looked at (server/http.ts today, off a Mac): a notice lost is a write never seen
  NotifyOnly: 'temporal',
  // a serve that starts takes the files as they are for what it knows: what was written while it was down is not seen
  NoStartLook: 'temporal',
  // a content taken while it is being written
  TakeHalf: 'NeverHalf violated',
  // a settled content that does not parse left out of the history: the file on disk is then a content nobody has
  DropBroken: 'temporal',
  // the preview and the room given whatever was recorded, parsing or not
  ShowBroken: 'Sound violated',
  // a git lock holds every taking back for as long as it lies there: one that git left behind stops the watch for ever
  StaleLock: 'temporal',
  // the preview and the room each read the file themselves: one shows or sends what the history does not have
  SeparateReads: 'NeverHalf, Recorded or Sound violated',
  // a write nobody saw recorded under whichever agent calls next (mcp/server.ts before step 2)
  NextCallerClaims: 'Honest violated',
  // an operation writes over the file whatever it holds now
  BlindWrite: 'NoSilentOverwrite violated',
  // NOT a guard turned off: the design itself, asked to keep every whole content that was ever on disk. It does not, and
  // nothing that looks can: two writes between two looks leave the first unseen. The document says so.
  EveryWrite: 'Kept violated',
};

const LEAVE = {
  // the design, as built (step 3)
  Leave: 'pass',
  // a serve that finds itself unused and only then stops taking requests: one that came in between is dropped
  LeaveTwoSteps: 'NoneDropped violated',
  // the lock given up before the file is gone: a second serve starts beside the one that is leaving
  LockFirst: 'OneServe violated',
};

const TRAY = {
  // the design, as built (step 6a)
  Tray: 'pass',
  // the videos and windows as they were before the serve answered: one asked for meanwhile goes with the app
  TrayStale: 'NoneLost or NotUnderAWindow violated',
  // a window that takes its exports with it, as it did before the tray
  TrayTakes: 'NoneLost violated',
};

const PUT_BACK = {
  // the design, as built (step 5)
  PutBack: 'pass',
  // a write noted once it is made: a serve that dies between the two leaves it for good
  NoteLate: 'Whole violated',
  // a note that outlives its operation by a moment taken for a lost one's
  DoneTakenBack: 'Whole violated',
  // whatever a noted file holds replaced by what it held: a program's own write since is lost
  PutBackBlind: 'OutsideKept violated',
};

check(here, 'Serve', SERVE, [
  { module: 'PutBack', expect: PUT_BACK },
  { module: 'Watch', expect: WATCH },
  { module: 'Leave', expect: LEAVE },
  { module: 'Tray', expect: TRAY },
]);
