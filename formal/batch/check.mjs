// Model-checks formal/batch/Batch.tla (a run of component elements drawn into one canvas while the preview plays:
// runtime/batch.ts, paintRun in runtime/runtime.ts) with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the code: the key holds what each element on shows and the theme, and a frame not batched hides the canvas. Any
  // change between frames (a value, on or off, paintable or not, the theme, play, pause, what is followed), and each
  // element is shown once, as it is now (Shown)
  Batch: 'pass',
  // a key without the theme: a theme switched while playing leaves the canvas in the old colours
  NoTheme: 'Shown violated',
  // a key of every element's value, on or not: one that goes off stays drawn in the canvas
  NoMembers: 'Shown violated',
  // a canvas left up when play stops: the element shows twice, its node over a picture of it
  NoHide: 'Shown violated',
};

check(here, 'Batch', EXPECT);
