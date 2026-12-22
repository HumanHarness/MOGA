import { check } from '../tlc.mjs';

check(import.meta.dirname, 'DownloadQueue', {
  DownloadQueue: 'pass',
  Unbounded: 'Exclusive violated',
  Discard: 'Retained violated',
  Restart: 'Resume violated',
  Arrival: 'FinalRevision violated',
  History: 'FinalRevision violated',
  NoDirect: 'Direct violated',
  Late: 'Terminal violated',
});
