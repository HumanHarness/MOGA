import { check } from '../tlc.mjs';

check(import.meta.dirname, 'ClipStills', {
  Check: 'pass',
  Floor: 'Tail violated',
  Average: 'Picture violated',
  Alias: 'Distinct violated',
  Stale: 'Visible violated',
  Leak: 'Released violated',
});
