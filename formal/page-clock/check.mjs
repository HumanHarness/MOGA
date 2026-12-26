// Model-checks formal/page-clock/PageClock.tla (when a framed preview's play looks at the time again:
// runtime/page-clock.ts) with TLC, once per config, and compares each result with EXPECT; formal/tlc.mjs runs it.
import { check } from '../tlc.mjs';

const here = import.meta.dirname;

const EXPECT = {
  // the page's own callbacks and the page around it, in any order: one ask out, each wait over once, none for ever
  PageClock: 'pass',
  // nobody answers: the page's own callbacks still move the play
  Unanswered: 'pass',
  // an ask with every wait: they pile up while the page's own callbacks come first
  AskEach: 'OneOut violated',
  // only the page around it is heard, and it never answers
  OnlyTold: 'temporal violated',
};

check(here, 'PageClock', EXPECT);
