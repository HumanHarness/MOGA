// Model-checks formal/look-alone/LookAlone.tla (one element looked at and heard alone: studio/features/alone.ts, the
// native stage's `shown`) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // what the tab in front shows is what is drawn and heard, whatever is edited, deleted or undone meanwhile
  LookAlone: 'pass',
  // each load starts showing everything: an edit in the element's tab brings the rest of the film back
  FreshSession: 'Drawn violated',
  // each load hands the speakers the whole film's sounds
  WholeSound: 'Heard violated',
  // a deleted element stays alone: nothing is drawn
  StaysGone: 'Drawn violated',
};

check(here, 'LookAlone', EXPECT);
