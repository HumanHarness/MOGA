import { check } from '../tlc.mjs';

check(import.meta.dirname, 'DeleteKeys', {
  'Delete-none': 'pass',
  'Delete-first': 'Exact violated',
  'Delete-guess': 'Atomic violated',
  'Delete-locked': 'Atomic violated',
  'Delete-stale': 'Atomic violated',
  'Delete-partial': 'Atomic violated',
});
