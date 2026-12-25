// Model-checks formal/page-domains/PageDomains.tla (the web domains a project lets its Html pages read from, and which
// of them this device has shown the person: core/page-domains.ts, ops/page-domains.ts) with TLC, once per config, and
// compares each result with EXPECT; formal/tlc.mjs runs it.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // a page has read only from domains the project names, and none counts as seen that was not shown
  PageDomains: 'pass',
  // what the project says when the person answers is marked, not what was on screen: one added meanwhile is never shown
  MarksNow: 'Told violated',
  // pages read from anywhere, as before (#2521)
  ReadsAny: 'Held violated',
  // a page open while a domain is taken away goes on with the old list
  KeepsOpen: 'Held violated',
};

check(here, 'PageDomains', EXPECT);
