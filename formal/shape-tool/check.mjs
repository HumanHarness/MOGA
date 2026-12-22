import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'ShapeTool', {
  ShapeTool: 'pass',
  DropOnRelease: 'NoGap',
  DropOnWrite: 'NoGap',
  PathOnly: 'Once',
  Twice: 'Once',
  SaveCancel: 'Once',
  LateChoice: 'DrawnAsPressed',
  NoDraw: 'DrawnAsPressed',
});
