import { check } from '../tlc.mjs';

check(import.meta.dirname, 'TsxRows', {
  TsxRows: 'pass',
  NoRefresh: 'Fresh violated',
  AcceptLate: 'NoStale violated or Fresh violated',
});
