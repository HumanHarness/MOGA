import { check } from '../tlc.mjs';

check(
  import.meta.dirname,
  'PageTextures',
  {
    PageTextures: 'pass',
    Retained: 'Released violated',
    Early: 'OncePerTarget violated',
  },
  [{ module: 'PageTargets', expect: { PageTargets: 'pass', MarkerOnly: 'RightPicture violated' } }],
);
