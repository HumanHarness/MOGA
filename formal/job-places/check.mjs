// Model-checks formal/job-places/Places.tla (who gets the places heavy work runs in: ops/proxy-jobs.ts) with TLC, once
// per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // exports and an asked job take places in the order they were asked
  Places: 'pass',
  // before #3028: an asked job waits while any export runs, and every export asked meanwhile goes first
  NoPlaces: 'Overtaken',
};

check(here, 'Places', EXPECT);
