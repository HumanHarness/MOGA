// Model-checks formal/site-frames/SiteFrames.tla (what browser storage gives up first: web/src/site-frames.ts,
// web/src/budget.ts) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // every project's frames are one cache, and go before media
  SiteFrames: 'pass',
  // a refused write looks at its own project's frames only: another project's fill storage and a document is lost
  OwnOnly: 'NoLoss violated',
  // media goes while frames that could be made again stay
  MediaFirst: 'FramesFirst violated',
};

check(here, 'SiteFrames', EXPECT);
