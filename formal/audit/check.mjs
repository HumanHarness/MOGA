// Model-checks formal/audit/Audit.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#audit is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: recorded in the doer's space, sent until D1 takes it, kept once there: every action reaches the
  // global trail, once
  Audit: 'pass',
  // sent once and forgotten: a lost send leaves an action out of the global trail for good
  NoOutbox: 'temporal violated',
  // taken whatever came before: a send arriving twice is kept twice
  NoDedupe: 'Once violated',
};

check(here, 'Audit', EXPECT);
