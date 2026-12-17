import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'Camera', {
  WrongCamera: 'OnlySelected violated',
  BothModes: 'Exclusive violated',
  Camera: 'pass',
});
