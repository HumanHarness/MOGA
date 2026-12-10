import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'ToolbarEdit', {
  SameTime: 'temporal violated',
  EarlyMeasurement: 'Matching violated',
  ToolbarEdit: 'pass',
});
