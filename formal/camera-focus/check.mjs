import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'CameraFocus', {
  CameraFocus: 'pass',
  NotAtomic: 'Exclusive violated',
  NoPark: 'NoKeyLoss violated',
  PartialUndo: 'Exclusive NoKeyLoss violated',
  StalePick: 'NoDangling violated',
  DeleteFollowed: 'NoDangling violated',
  Loop: 'NoLoop violated',
  ActiveCamera: 'OnlySelected violated',
});
