import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(
  fileURLToPath(new URL('.', import.meta.url)),
  'ToolbarPictures',
  {
    WrongFrame: 'OwnPicture violated',
    LateCrop: 'OwnPicture violated',
    ToolbarPictures: 'pass',
  },
  [{ module: 'ToolbarRows', expect: { RebuiltRow: 'KeepsCard violated', KeyedRow: 'pass' } }],
);
