// Model-checks the lossless frame preview's RAM, disk and manifest interleavings (README.md).
import { check } from '../tlc.mjs';
check(import.meta.dirname, 'FramePreview', {
  Sound: 'pass',
  Backed: 'CoverageBacked',
  NoFilter: 'ShownIsCurrent',
  Relabel: 'ShownIsCurrent',
  Torn: 'ShownIsCurrent',
  Blind: 'ShownIsCurrent',
});
