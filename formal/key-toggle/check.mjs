import { check } from '../tlc.mjs';

check(import.meta.dirname, 'Toggle', {
  Toggle: 'pass',
  Before: 'Available violated',
  ClampZero: 'AtPlayhead violated',
});
