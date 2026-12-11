// Model-checks formal/profile/Profile.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below); formal/tlc.mjs runs it. docs/decisions/hub.md#personal-spaces is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design: the space alone writes the row, whole and stamped, until D1 takes it: the card comes to the profile
  Profile: 'pass',
  // written once and forgotten: a lost write leaves the old name on the card for good
  NoOutbox: 'temporal violated',
  // taken whatever its stamp: a write landing late puts an older name back
  NoStamp: 'temporal violated',
  // publishing writes the row itself and the space never learns it owes one: a rename after never reaches the card
  NoTellSpace: 'temporal violated',
};

check(here, 'Profile', EXPECT);
