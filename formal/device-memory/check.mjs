import { check } from '../tlc.mjs';

check(import.meta.dirname, 'DeviceMemory', { Check: 'pass', Race: ['NoOverlap'], Admission: 'pass' }, [
  { module: 'Shared', expect: { Shared: 'pass' } },
  { module: 'Pages', expect: { Pages: 'pass', PerCall: ['OneEmergency'] } },
  { module: 'Window', expect: { Window: 'pass', Unheard: ['temporal'], Early: ['Within'] } },
  {
    module: 'Waiting',
    expect: {
      Waiting: 'pass',
      WaitingHuge: 'pass',
      // each takes what comes free as it finds it: a large borrowing waits for ever while small ones come and go
      NoQueue: ['temporal'],
      // the place of a process that died is never taken away
      DeadWaits: ['temporal'],
      // one that can never be met keeps its place
      HugeHolds: ['temporal'],
      // work for later goes by when it came alone
      LaterFirst: ['AskedFirst'],
      // a job that needs a second borrowing waits behind one that waits for its first
      NoPlace: ['temporal'],
    },
  },
]);
