// studio/features/imports.tsx follows a job through studio/features/watch-download.ts and ops/download.ts.
import { check } from '../tlc.mjs';

check(import.meta.dirname, 'ImportJob', { ImportJob: 'pass' });
