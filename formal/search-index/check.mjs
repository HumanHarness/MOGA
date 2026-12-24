import { check } from '../tlc.mjs';

check(import.meta.dirname, 'SearchIndex', {
  SearchIndex: 'pass',
  NoLock: 'Exclusive violated',
  NoStamp: 'Fresh violated',
  NoWait: 'temporal violated',
});
