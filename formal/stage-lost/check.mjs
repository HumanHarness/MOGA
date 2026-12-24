// Model-checks formal/stage-lost/StageLost.tla (a web stage page whose graphics device is lost: runtime/engine-serve.ts,
// runtime/engine-stage.ts) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the device goes at any moment, edits come at any moment: the stage ends up right
  StageLost: 'pass',
  // the composition takes the device down each time: the load fails with the reason
  Fatal: 'pass',
  // nobody hears of the loss: a blank canvas for good
  Unheard: 'temporal violated',
  // a page that never drew starts again too: over and over
  AlwaysRestart: 'temporal violated',
};

check(here, 'StageLost', EXPECT);
