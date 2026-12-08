// Model-checks formal/fans/Fans.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#personal-spaces is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: a favorite kept in the space, sent to the tally until it takes it, numbered, and naming its package by
  // when it was made: lost, doubled or late, the count on the card comes to what the spaces keep
  Fans: 'pass',
  // sent once and forgotten: a lost message leaves the count wrong for good
  NoOutbox: 'temporal violated',
  // taken whatever its number: an older message arriving after a newer one turns a dropped favorite back on
  NoVersion: 'temporal violated',
  // a package deleted and its name taken: the old one's fans are counted for the new one
  NoBorn: 'temporal violated',
};

check(here, 'Fans', EXPECT);
