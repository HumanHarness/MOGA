// Model-checks formal/agent/Agent.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/sync.md#remote-mcp is the design.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // the design: ok once the room applied it, an edit cut off settled in the room's turn, a new machine from the room
  Agent: 'pass',
  // ok once the machine's own files have it: the machine stops before sending, and the edit the agent was told landed is lost
  NoWait: 'Acked violated',
  // "not applied" said without fencing the stopped copy: its message still on the wire lands after, and a retry applies it twice
  NoFence: 'Settled violated',
  // a machine back up sends what its kept disk had not sent, as a new copy the fence does not cover: it lands after "not applied"
  Disk: 'Settled violated',
};

// Chat asks are delivered to one running home copy. The room's remote MCP edit fence is separate.
const HANDOFF = {
  Handoff: 'pass',
  RetryTurn: 'Once violated', // A lost done starts an already completed turn again.
  QueuedAfterCancel: 'Withdrawn violated', // A queued callback outlives the ask the sender took back.
  LostDone: 'Settled violated', // The home saw a replay but did not acknowledge it.
  EarlyDone: 'Visible violated', // The room forgets the ask before it has the chat.
};

// A built-in chat turn pins the versions it wrote with its own file tools (mcp/server.ts, issue #2043).
const TURN_PIN = {
  TurnPin: 'pass',
  // Before #2043 link pinned without settling the turn's files first: a composition the turn wrote was "now", and link
  // refused the comparison, so a pin asked after the turn wrote never came (PinAnswered, a liveness property).
  NoSettle: 'temporal violated',
};

// Issue #2045: the home's process killed or cut off, the sender taking the ask over, the asker's access changing
// between take and execute. Current is the code before the fix: every guard off.
const TAKEOVER = {
  Takeover: 'pass',
  NoMarker: 'NoStaleWrite violated',
  ScanFirst: 'NoStaleWrite violated',
  Current: 'Surfaced violated', // the ask still waits for its home while its tool has run
  NoLease: 'Once violated', // the tool ran, the home is killed, the sender takes the ask back and runs it again
  Unfenced: 'NoStaleWrite violated', // the asker leaves after the tool ran; the room takes the turn's result anyway
  NoExecCheck: 'NoLateExec violated', // the asker leaves after the take; the tool runs for them
  // a tool's check answered a moment ago is reused: a tool may run for an asker who left within that bound, never past it
  Strict: 'NoLateExecStrict violated',
  // a check that cannot reach the room refuses: the turn stops under a lease still its own, starts again, and runs the
  // tool that already ran a second time
  DropRefuse: 'Once violated',
  // the conversation answers any message it has: a turn whose process stopped before its tool (the ask waiting again)
  // or a confirmed one is done without running
  DedupAny: 'DoneRan violated',
  // the lease's time counted from the take: a run longer than that loses its lease the moment its network drops
  BriefLapse: 'NoBriefLapse violated',
};

check(here, 'Agent', EXPECT, [
  { module: 'Handoff', expect: HANDOFF },
  { module: 'TurnPin', expect: TURN_PIN },
  { module: 'Takeover', expect: TAKEOVER },
  {
    module: 'Stream',
    expect: {
      Stream: 'pass',
      StreamBefore: 'Ends violated', // Another copy's turn is shown as running until this one joins again (#2715).
      StreamNoBeat: 'Steady violated', // A long tool writes nothing: its turn goes off the screen while it runs.
      StreamAtOnce: 'Steady violated', // Dropped as soon as the room says its copy left: a short drop makes it blink.
    },
  },
]);
