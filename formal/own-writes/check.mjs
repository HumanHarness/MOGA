import { check } from '../tlc.mjs';

check(import.meta.dirname, 'OwnWrites', {
  // the code: one line, the project checked again before an undo is said, a failed undo told on close
  OwnWrites: 'pass',
  // before #2490: the project was not checked again once the rows were read
  SaidLate: 'SaidHere violated',
  // before #2490: every undo refused counted as saved
  AnyUndoSaved: 'ClosedHonest violated',
  // before #2490: a sound's effect was removed outside the line, so the next edit did not know it as its own
  RemoveAside: 'RefusedByOthers violated',
  // before #2445: nothing waited for the one before it
  NoLine: 'InOrder violated',
});
