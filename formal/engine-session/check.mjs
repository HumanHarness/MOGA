import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'Session', {
  safe: 'pass',
  discard: 'Drain violated',
  reuse: 'Live violated',
  repeat: 'Once violated',
});
