// Model-checks formal/play-clock/PlayClock.tla with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it. The model stands for
// studio/ext/moga-native/src/stage.rs (render, now), engine/src/playback.rs (Playback::now, exact) and
// engine/src/frame_cache.rs; docs/decisions/media.md#frame-cache is the design.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // the design, played exact: a frame from the cache is the frame drawn last, a draw is kept under its first key,
  // and a hit needs the frame's key now
  PlayClock: 'pass',
  // the same in real time, where the film follows the clock and may skip
  RealTime: 'pass',
  // a frame shown from the cache forgotten as the frame drawn last (before 88b2bddc): the next draw is not held to
  // the frame after it, and exact playing skips the frames the clock passed
  ForgetLast: 'ExactSkipsNone violated',
  // a draw kept under the key its frame has when it ends: an edit during the draw keeps the old picture under the
  // new key
  KeyAtEnd: 'KeptIsDrawn violated',
  // a hit on any frame kept at that place: after an edit the old picture shows
  AnyKept: 'HitIsCurrent violated',
};

check(here, 'PlayClock', EXPECT);
