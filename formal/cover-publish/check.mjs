import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'CoverPublish', { Shared: 'CorrectCover violated', Private: 'pass' });
