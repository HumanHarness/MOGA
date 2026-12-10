import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(
  fileURLToPath(new URL('.', import.meta.url)),
  'PanelResize',
  {
    CallbackPixels: 'NoWrongSizePaint violated',
    WrongViewport: 'NoWrongSizePaint violated',
    PanelResize: 'pass',
  },
  [
    {
      module: 'PanelSurface',
      expect: { HeldSurface: 'KeepsFinalWidth violated', SurfaceBacklog: 'KeepsFinalWidth violated', PanelSurface: 'pass' },
    },
    {
      module: 'PanelCamera',
      expect: { WidthRatio: 'ImageMatches violated', FloorCamera: 'ImageMatches violated', PanelCamera: 'pass' },
    },
  ],
);
