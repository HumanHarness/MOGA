import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'LayerDepth', {
  LoseKeys: 'Preserved violated',
  ProjectOld: 'Compatible violated',
  LayerDepth: 'pass',
});
