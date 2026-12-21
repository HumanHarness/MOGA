import { check } from '../tlc.mjs';

export const deletion = {
  'Delete-none': 'pass',
  'Delete-first': 'Exact violated',
  'Delete-guess': 'Atomic violated',
  'Delete-locked': 'Atomic violated',
  'Delete-stale': 'Atomic violated',
  'Delete-partial': 'Atomic violated',
};

if (import.meta.main) check(import.meta.dirname, 'DeleteKeys', deletion);
