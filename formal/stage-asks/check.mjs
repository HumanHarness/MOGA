// Model-checks formal/stage-asks/StageAsks.tla (the files a stage page asks its Studio for: runtime/app-fetch.ts,
// studio/features/stage-asks.ts) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // each page numbers its asks from a start of its own: no answer reaches another page's ask
  StageAsks: 'pass',
  // every page counts from 1: an answer to the page before is taken for this one's ask
  SameNumbers: 'Right violated',
};

check(here, 'StageAsks', EXPECT);
