import { check } from '../tlc.mjs';

check(import.meta.dirname, 'PlayBar', { Wall: 'Forward violated', PlayBar: 'pass' });
