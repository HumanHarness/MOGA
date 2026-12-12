// Model-checks formal/provider-setup/Setup.tla with TLC, once per config, and compares each result with what the config
// is expected to give (EXPECT below); formal/tlc.mjs runs it. studio/features/provider-setup.ts is the code it models.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: the form says what the service named as missing, only for the last ask of the service picked now, and
  // a custom service that lists no models takes a model id typed: a person who fills every step is connected
  Setup: 'pass',
  // any answer that is not ready says 还差一个 key: a custom service with its key kept but no model says the key is missing
  NoReason: 'Truthful violated',
  // an answer about the service before lands on the one picked since: a move SETUP does not have (editing to missing),
  // or a missing piece of the service before said of this one
  NoStamp: 'Moves Truthful violated',
  // a model only from the service's list: a custom service that lists none can never be ready
  NoTyped: 'temporal violated',
  // the code before: all three at once (which TLC finds first depends on its workers' order)
  Before: 'Moves Truthful violated',
};

check(here, 'Setup', EXPECT);
