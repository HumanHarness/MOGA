import { check } from '../tlc.mjs';

check(import.meta.dirname, 'TimelineView', {
  TimelineView: 'pass',
  ForgetChoice: 'ChoiceKept violated',
  IgnoreScroll: 'FitAvailable violated',
  SkipFollow: 'HeadVisible violated',
});
