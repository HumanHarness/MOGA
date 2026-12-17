import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'CameraTools', {
  LateCheck: 'NoPartial violated',
  LeakedSchema: 'Scoped violated',
  CameraTools: 'pass',
});
