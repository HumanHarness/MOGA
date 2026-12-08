// Model-checks formal/agent/Agent.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/sync.md#remote-mcp is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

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

check(here, 'Agent', EXPECT);
