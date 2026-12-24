// Model-checks formal/open-element/OpenElement.tla (a layer of a composition in TSX opened from the search palette:
// studio/features/open-element.ts) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  OpenElement: 'pass',
  // any timeline taken for the opening waiting: an earlier one's lands the later layer with another composition's times
  Untagged: 'Right violated',
  // the opening kept when another tab comes to the front: it picks and seeks when the person comes back
  Kept: 'NoJump violated',
};

check(here, 'OpenElement', EXPECT);
