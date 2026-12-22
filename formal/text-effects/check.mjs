import { check } from '../tlc.mjs';

check(import.meta.dirname, 'TextEffects', { TextEffects: 'pass', Before: 'Chain violated' });
