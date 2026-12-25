import { check } from '../tlc.mjs';

check(import.meta.dirname, 'SearchIndex', {
  SearchIndex: 'pass',
  NoLock: 'Exclusive violated',
  NoStamp: 'Fresh violated',
  NoHear: 'Told violated',
  NoWait: 'temporal violated',
});
