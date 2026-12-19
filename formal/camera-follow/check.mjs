// Model-checks formal/camera-follow/CameraFollow.tla with TLC (formal/tlc.mjs): a Camera following a layer through a
// spring (issue 627), once with the code's guards and once with each turned off.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'CameraFollow', {
  CameraFollow: 'pass',
  NotAtomic: 'OffsetMeant violated',
  NoPark: 'NoPlaceLoss violated',
  PartialUndo: 'OffsetMeant NoPlaceLoss violated',
  StalePick: 'NoDangling violated',
  Unchecked: 'NoDangling NoConflict violated',
  Loop: 'NoLoop violated',
  Parented: 'NoConflict violated',
  ActiveCamera: 'OnlySelected violated',
  Stateful: 'ScrubIsPlay violated',
});
