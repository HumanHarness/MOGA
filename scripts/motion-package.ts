// @moga/motion (examples/motion): the same as `node scripts/official-package.ts motion`.
//   node scripts/motion-package.ts [--version 1.0.0] [--publish] [project…]
import { officialPackage } from './official-package.ts';

await officialPackage('motion', process.argv.slice(2));
